"""Spatial precision, subtype classification and joint corridor cuts."""

import csv
from types import SimpleNamespace

import psycopg
import pytest
from shapely.geometry import LineString, box

from pipelines.fusion import corridors
from pipelines.publication import observed_detail

PERIOD = "2024-wd-1824"
CASE = {
    "family": "onsv",
    "year": "2024",
    "day_type": "weekday",
    "band": "3",
    "district_ubigeo": "150101",
    "location_basis": "occurrence_district",
    "precision": "street",
    "matched_streets": "ABANCAY",
    "pedestrian_injured": "",
    "pedestrian_deceased": "",
    "collision_type": "atropello",
    "severity": "fatal",
    "allocation": '{"F1-C1": 0.75, "F1-C2": 0.25}',
}


def write_cases(path, rows):
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["event_id", *CASE])
        writer.writeheader()
        for i, row in enumerate(rows):
            writer.writerow({**CASE, **row, "event_id": f"internal-{i}"})


def test_cases_keep_district_only_and_use_fused_weights(tmp_path):
    path = tmp_path / "events.csv"
    write_cases(
        path,
        [
            {},
            {"precision": "street", "location_basis": "station_proxy", "collision_type": ""},
            {
                "precision": "point",
                "location_basis": "point",
                "matched_streets": "",
                "allocation": '{"F1-C2": 1}',
                "collision_type": "otro",
            },
            {
                "precision": "intersection",
                "matched_streets": "ABANCAY|JUNIN",
                "allocation": '{"F1-C1": 1}',
                "collision_type": "atropello_fuga",
            },
        ],
    )
    groups = {
        (pid, rep, unit): (counts, rows)
        for pid, rep, unit, counts, rows in observed_detail.case_groups(path)
    }
    counts, district = groups[PERIOD, "district-43", "150101"]
    assert counts == {"atropello": 1, "sin_clasificar": 1, "otro": 1, "atropello_fuga": 1}
    assert district[1]["precision"] == "district" and district[1]["streets"] == []
    assert district[2]["precision"] == "point" and district[2]["streets"] == []
    assert district[3]["streets"] == ["Abancay", "Junin"]
    assert "event_id" not in district[0]
    assert groups[PERIOD, "grid-1km", "F1-C1"][0] == {"atropello": 0.75, "atropello_fuga": 1}
    assert groups[PERIOD, "grid-1km", "F1-C2"][0] == {"atropello": 0.25, "otro": 1}


def test_corridor_cuts_reconcile_assignments_and_separate_homonyms(tmp_path, monkeypatch):
    line_a = LineString([(0, 0), (1000, 0)])
    line_b = LineString([(0, 0), (0, 1000)])
    districts = [
        SimpleNamespace(ubigeo=d, geometry=box(-10, -10, 1010, 1010)) for d in ("150101", "150131")
    ]
    monkeypatch.setattr(corridors, "load_districts", lambda _: districts)
    monkeypatch.setattr(corridors, "read_streets", lambda _: [])
    monkeypatch.setattr(
        corridors,
        "DistrictStreetIndex",
        lambda *_: SimpleNamespace(streets={"ABANCAY": line_a, "JUNIN": line_b}),
    )
    monkeypatch.setattr(corridors, "TO_ANALYSIS", SimpleNamespace(transform=lambda *_: (500, 30)))
    monkeypatch.setattr(corridors, "to_public", lambda geom: geom)
    (tmp_path / "grid.geojson").write_text('{"grid": {}}')
    harmonized = tmp_path / "harmonized.csv"
    harmonized.write_text("event_id,latitude,longitude\ninternal-4,-12,-77\n")
    write_cases(
        tmp_path / "events.csv",
        [
            {},
            {"precision": "intersection", "matched_streets": "ABANCAY|JUNIN", "collision_type": ""},
            {"year": "2023", "day_type": "weekend", "band": "0"},
            {"district_ubigeo": "150131", "collision_type": "choque_y_atropello"},
            {"precision": "point", "matched_streets": ""},
            {"location_basis": "station_proxy", "year": "2011", "family": "cenacom"},
            {"year": "2016", "family": "cenacom"},
        ],
    )
    result = corridors.build(tmp_path, harmonized, tmp_path, None)
    rows = {f["properties"]["corridor_id"]: f["properties"] for f in result["features"]}
    lima, san_isidro = rows["150101:ABANCAY"], rows["150131:ABANCAY"]
    assert lima["events"] == 4.5
    assert lima["by_cut"]["2024|weekday|3"] == {"onsv": {"atropello": 2, "sin_clasificar": 0.5}}
    assert lima["by_cut"]["2023|weekend|0"] == {"onsv": {"atropello": 1}}
    assert lima["by_cut"]["2016|weekday|3"] == {"cenacom": {"atropello": 1}}
    assert lima["by_type"] == {"atropello": 4, "sin_clasificar": 0.5}
    assert rows["150101:JUNIN"]["events"] == 0.5
    assert san_isidro["by_type"] == {"choque_y_atropello": 1}
    assert result["summary"]["located_years"] == ["2016", "2023", "2024"]
    assert sum(p["events"] for p in rows.values()) == result["summary"]["events_assigned"] == 6


def test_observed_api_without_and_with_publication(client, database, tmp_path):
    query = {"unit_id": "F1-C1", "period_id": PERIOD}
    assert client.get("/api/v1/observed-cases", params=query).json()["status"] == "unpublished"
    path = tmp_path / "events.csv"
    write_cases(path, [{}, {"collision_type": "", "precision": "intersection"}])
    with psycopg.connect(database["owner"]) as conn:
        with conn.cursor() as cur:
            assert observed_detail.publish(cur, "demo-run", path)
            cur.execute("""UPDATE model_card SET corridor_summary =
                        corridor_summary || '{"observed_cases":true}'::jsonb""")
    try:
        summary = client.get("/api/v1/observed-cases", params=query).json()
        assert summary["total_cases"] == 2 and summary["cases"] == []
        assert summary["by_type"] == {"atropello": 0.75, "sin_clasificar": 0.75}
        page = client.get(
            "/api/v1/observed-cases", params={**query, "limit": 1, "offset": 1}
        ).json()
        assert len(page["cases"]) == 1 and page["cases"][0]["type"] == "sin_clasificar"
        assert page["cases"][0]["precision"] == "intersection"
        zero = client.get("/api/v1/observed-cases", params={**query, "unit_id": "F5-C1"}).json()
        assert zero["status"] == "available" and zero["total_cases"] == 0
        assert (
            client.get(
                "/api/v1/observed-cases", params={**query, "period_id": "2019-wd-1824"}
            ).status_code
            == 404
        )
        assert (
            client.get("/api/v1/observed-cases", params={**query, "limit": 51}).status_code == 422
        )
    finally:
        with psycopg.connect(database["owner"]) as conn:
            conn.execute("DELETE FROM observed_case_group WHERE run_id = 'demo-run'")
            conn.execute(
                "UPDATE model_card SET corridor_summary = corridor_summary - 'observed_cases'"
            )


@pytest.mark.usefixtures("database")
def test_reference_and_adjusted_filter(client):
    close = client.get("/api/v1/map-reference", params={"lat": -12.045, "lng": -77.035}).json()
    assert close["district_name"] == "Lima" and close["street"] == "Abancay"
    far = client.get("/api/v1/map-reference", params={"lat": -12.041, "lng": -77.039}).json()
    assert far["district_name"] == "Lima" and far["street"] is None
    outside = client.get("/api/v1/map-reference", params={"lat": -12.07, "lng": -77.035}).json()
    assert outside["district_name"] is None and outside["street"] is None
    exact = client.get("/api/v1/corridors", params={"corridor_id": "150101:ABANCAY"}).json()
    assert exact["features"][0]["properties"]["by_cut"] is None
    filtered = client.get(
        "/api/v1/corridors", params={"ranking": "adjusted", "min_length_km": 2, "limit": 1}
    ).json()
    assert filtered["features"] == []
