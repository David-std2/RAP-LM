"""Analyst resources (decision D-09): corridors, explanations and model card.

Read-only views over batch outputs of the active published run. They add
street-level precision and model transparency without running the network on
request (RG-02) and without prescribing interventions (RG-03).
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel
from sqlalchemy import Connection, bindparam, text

from raster_api.db import get_connection
from raster_api.v1 import repository as repo
from raster_api.v1.errors import ApiError
from raster_api.v1.router import UBIGEO, UnitTypeQ, _csv
from raster_api.v1.schemas import ErrorResponse, Meta
from raster_api.v1.service import Context

router = APIRouter(
    prefix="/api/v1", responses={404: {"model": ErrorResponse}, 503: {"model": ErrorResponse}}
)
Conn = Annotated[Connection, Depends(get_connection)]


class Explanation(BaseModel):
    meta: Meta
    unit_id: str
    unit_type: str
    years: list[int]
    observing_family: list[str]
    expected_events: list[float]
    observed_events: list[float]
    attribution_year: int
    attribution_groups: list[str]
    attribution_pct: list[float]
    whatif_factors: list[float] | None
    whatif: dict[str, list[float]] | None
    saliency: list[tuple[str, float]] | None = None  # [unit_id, weight 0..1], strongest 40 cells
    # [indicator, value, percentile among units of the same view] (D-12)
    context_profile: list[tuple[str, float, float]] | None = None


class ModelCard(BaseModel):
    meta: Meta
    card: dict[str, Any]
    benchmark: dict[str, Any]
    corridor_summary: dict[str, Any] | None


def _card(ctx: Context) -> dict[str, Any]:
    row = (
        ctx.conn.execute(text("SELECT * FROM model_card WHERE run_id = :r"), {"r": ctx.run_id})
        .mappings()
        .first()
    )
    if row is None:
        raise ApiError(404, "NO_MODEL_CARD", "The published run has no analyst layers yet.")
    return dict(row)


@router.get("/corridors", summary="Street corridors with recorded collisions (GeoJSON)")
def get_corridors(
    conn: Conn,
    district_ids: Annotated[str | None, Query(description="Comma-separated UBIGEO")] = None,
    limit: Annotated[int, Query(ge=1, le=2000)] = 300,
    min_events: Annotated[float, Query(ge=0)] = 1,
    min_length_km: Annotated[float, Query(ge=0)] = 0,
    ranking: Literal["events", "adjusted"] = "events",
    corridor_id: Annotated[str | None, Query(max_length=80)] = None,
) -> Response:
    ctx = Context(conn)
    districts = _csv(district_ids, "district_ids", UBIGEO)
    where = "AND c.district_id IN :d" if districts else ""
    by_id = "AND c.corridor_id = :id" if corridor_id else ""
    order = "rate_adj" if ranking == "adjusted" else "events"
    # Compute the prior from the full published city network before any UI filters.
    q = text(
        f"""
        WITH prior AS (
          SELECT sum(events) / nullif(sum(length_km), 0) AS city_rate
          FROM corridor WHERE run_id = :r
        ), ranked AS (
          SELECT c.*, (c.events + 0.5 * prior.city_rate) / (c.length_km + 0.5) AS rate_adj
          FROM corridor c CROSS JOIN prior
          WHERE c.run_id = :r AND c.events >= :m AND c.length_km >= :km {where} {by_id}
          ORDER BY {order} DESC, c.corridor_id LIMIT :lim
        )
        SELECT json_build_object('type', 'FeatureCollection', 'run_id', :r,
          'coverage', (SELECT corridor_summary->'coverage' FROM model_card WHERE run_id = :r),
          'located_years', (SELECT corridor_summary->'located_years'
                            FROM model_card WHERE run_id = :r),
          'features', coalesce(json_agg(json_build_object(
            'type', 'Feature', 'id', c.corridor_id,
            'properties', json_build_object(
              'corridor_id', c.corridor_id, 'district_id', c.district_id,
              'district_name', d.name, 'street', c.street, 'length_km', c.length_km,
              'events', c.events, 'events_per_km', c.events_per_km, 'rank', c.rank,
              'rate_adj', c.rate_adj, 'by_type', c.by_type,
              'by_cut', CASE WHEN :detail THEN c.by_cut END,
              'cumulative_event_share', c.cumulative_event_share, 'injured', c.injured,
              'deceased', c.deceased, 'mean_risk_index', c.mean_risk_index,
              'by_family', c.by_family, 'by_year', c.by_year, 'by_subperiod', c.by_subperiod,
              'located_via', c.located_via, 'by_vehicle', c.by_vehicle, 'by_factor', c.by_factor),
            'geometry', ST_AsGeoJSON(c.geom, 6)::json)
            ORDER BY c.{order} DESC, c.corridor_id), '[]'::json))::text
        FROM ranked c JOIN district d ON d.district_id = c.district_id
        """
    )
    params: dict[str, Any] = {
        "r": ctx.run_id, "m": min_events, "lim": limit, "km": min_length_km,
        "detail": bool(corridor_id),
    }
    if corridor_id:
        params["id"] = corridor_id
    if districts:
        q = q.bindparams(bindparam("d", expanding=True))
        params["d"] = districts
    return Response(conn.execute(q, params).scalar_one(), media_type="application/geo+json")


class CaseContribution(BaseModel):
    type: str
    severity: str
    precision: str
    location_basis: str
    family: str
    streets: list[str]
    weight: float


class ObservedCases(BaseModel):
    run_id: str
    status: Literal["available", "unpublished", "outside_coverage"]
    total_cases: int | None = None
    by_type: dict[str, float] | None = None
    cases: list[CaseContribution] = []


@router.get("/observed-cases", response_model=ObservedCases)
def get_observed_cases(
    conn: Conn,
    unit_id: str,
    period_id: str,
    unit_type: UnitTypeQ = "cell",
    limit: Annotated[int, Query(ge=0, le=50)] = 0,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ObservedCases:
    ctx = Context(conn)
    ctx.unit(unit_type, unit_id)
    period = ctx.period(period_id)
    if not any(period.observing_sources):
        return ObservedCases(run_id=ctx.run_id, status="outside_coverage")
    published = conn.execute(
        text("SELECT corridor_summary->'observed_cases' FROM model_card WHERE run_id = :r"),
        {"r": ctx.run_id},
    ).scalar()
    if not published:
        return ObservedCases(run_id=ctx.run_id, status="unpublished")
    row = conn.execute(
        text("""
        SELECT by_type, jsonb_array_length(cases) AS total_cases,
          ARRAY(SELECT value FROM jsonb_array_elements(cases) WITH ORDINALITY
                ORDER BY ordinality LIMIT :lim OFFSET :off) AS page
        FROM observed_case_group
        WHERE run_id = :r AND period_id = :p AND representation_id = :rep AND unit_id = :u
        """),
        {"r": ctx.run_id, "p": period_id, "rep": repo.REPRESENTATION[unit_type],
         "u": unit_id, "lim": limit, "off": offset},
    ).mappings().first()
    return ObservedCases(
        run_id=ctx.run_id, status="available",
        total_cases=row["total_cases"] if row else 0,
        by_type=row["by_type"] if row else {},
        cases=[CaseContribution(**case) for case in row["page"]] if row else [],
    )


class MapReference(BaseModel):
    run_id: str
    district_name: str | None
    street: str | None


@router.get("/map-reference", response_model=MapReference)
def get_map_reference(
    conn: Conn,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lng: Annotated[float, Query(ge=-180, le=180)],
) -> MapReference:
    ctx = Context(conn)
    params = {"r": ctx.run_id, "lat": lat, "lng": lng}
    point = "ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)"
    districts = conn.execute(text(f"""
        SELECT district_id, name FROM district WHERE ST_Covers(geom, {point}) LIMIT 2
    """), params).mappings().all()
    if len(districts) != 1:
        return MapReference(run_id=ctx.run_id, district_name=None, street=None)
    district = districts[0]
    streets = conn.execute(text(f"""
        SELECT street, ST_Distance(geom::geography, ({point})::geography) AS metres
        FROM corridor
        WHERE run_id = :r AND district_id = :d AND ST_DWithin(geom, {point}, 0.001)
        ORDER BY metres LIMIT 2
    """), {**params, "d": district["district_id"]}).mappings().all()
    street = None
    if streets and streets[0]["metres"] <= 35:
        if len(streets) == 1 or streets[1]["metres"] - streets[0]["metres"] >= 15:
            street = streets[0]["street"]
    return MapReference(run_id=ctx.run_id, district_name=district["name"], street=street)


@router.get(
    "/explanations",
    response_model=Explanation,
    summary="How the network estimates one unit: expected vs observed, drivers, what-if",
)
def get_explanation(conn: Conn, unit_id: str, unit_type: UnitTypeQ = "cell") -> Explanation:
    ctx = Context(conn)
    ctx.unit(unit_type, unit_id)
    card = _card(ctx)
    row = (
        conn.execute(
            text("""SELECT * FROM unit_explanation
                WHERE run_id = :r AND representation_id = :rep AND unit_id = :u"""),
            {"r": ctx.run_id, "rep": repo.REPRESENTATION[unit_type], "u": unit_id},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise ApiError(
            404, "NO_EXPLANATION", "No explanation stored for this unit.", {"unit_id": unit_id}
        )
    return Explanation(
        meta=ctx.meta(),
        unit_id=unit_id,
        unit_type=unit_type,
        years=card["series_years"],
        observing_family=card["observing_family"],
        expected_events=row["expected_events"],
        observed_events=row["observed_events"],
        attribution_year=card["attribution_year"],
        attribution_groups=card["attribution_groups"],
        attribution_pct=row["attribution"],
        whatif_factors=card["whatif_factors"] if row["whatif"] else None,
        whatif=row["whatif"],
        saliency=row.get("saliency"),
        context_profile=row.get("context_profile"),
    )


@router.get("/model", response_model=ModelCard, summary="Model card, training curves and benchmark")
def get_model(conn: Conn) -> ModelCard:
    ctx = Context(conn)
    card = _card(ctx)
    metrics = ctx.run["metrics"]
    metrics = json.loads(metrics) if isinstance(metrics, str) else metrics
    return ModelCard(
        meta=ctx.meta(),
        card=card["card"],
        benchmark=metrics,
        corridor_summary=card["corridor_summary"],
    )


class ForecastRow(BaseModel):
    unit_id: str
    display_name: str
    district_id: str
    district_name: str
    risk_index: float
    risk_level: str
    index_low: float
    index_high: float
    previous_index: float
    expected_events: float | None


class Forecast(BaseModel):
    meta: Meta
    unit_type: str
    horizon_year: int
    last_observed_year: int
    day_type: str
    band: int
    horizon_years: list[int]
    data: list[ForecastRow]


@router.get(
    "/forecast",
    response_model=Forecast,
    summary="Annual forecast of the published network, including chained horizons",
)
def get_forecast(
    conn: Conn,
    unit_type: UnitTypeQ = "district",
    day_type: Annotated[str, Query(pattern="^(weekday|weekend)$")] = "weekday",
    band: Annotated[int, Query(ge=0, le=3)] = 0,
    horizon_year: Annotated[int | None, Query(ge=2000, le=2100)] = None,
) -> Forecast:
    ctx = Context(conn)
    years = [
        r[0]
        for r in conn.execute(
            text("SELECT DISTINCT horizon_year FROM forecast WHERE run_id = :r ORDER BY 1"),
            {"r": ctx.run_id},
        )
    ]
    year = horizon_year if horizon_year is not None else (years[0] if years else None)
    rows = (
        conn.execute(
            text("""
                SELECT f.unit_id, u.display_name, u.district_id, d.name AS district_name,
                       f.horizon_year, f.risk_index, f.risk_level, f.index_low, f.index_high,
                       f.previous_index, f.expected_events
                FROM forecast f
                JOIN spatial_unit u USING (representation_id, unit_id)
                JOIN district d ON d.district_id = u.district_id
                WHERE f.run_id = :r AND f.representation_id = :rep
                  AND f.day_type = :dt AND f.band = :b AND f.horizon_year = :y
                ORDER BY f.risk_index DESC, f.unit_id"""),
            {
                "r": ctx.run_id,
                "rep": repo.REPRESENTATION[unit_type],
                "dt": day_type,
                "b": band,
                "y": year,
            },
        )
        .mappings()
        .all()
    )
    if not rows:
        raise ApiError(
            404,
            "NO_FORECAST",
            "No forecast for the requested year and subperiod in the published run.",
        )
    horizon = rows[0]["horizon_year"]
    return Forecast(
        meta=ctx.meta(),
        unit_type=unit_type,
        horizon_year=horizon,
        last_observed_year=years[0] - 1,
        horizon_years=years,
        day_type=day_type,
        band=band,
        data=[ForecastRow(**{k: v for k, v in r.items() if k != "horizon_year"}) for r in rows],
    )
