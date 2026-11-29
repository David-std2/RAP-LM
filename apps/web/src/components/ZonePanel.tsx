// Zone panel (EP-02, EP-05; RF-02, RF-07, RF-08; HU-06..HU-08, HU-22..HU-26).
// Cards that answer, for the selected cell or district: how high is the risk,
// what the network expected vs what was recorded each year, when in the day,
// of which type and severity, what drives the estimate, what if the context
// changed, which streets concentrate the record and where the data comes from.

import { Fragment, useMemo, useState } from "react";

import { api } from "../api/client";
import type { CorridorCollection, Explanation, RiskResult } from "../api/types";
import { useApi } from "../api/useApi";
import { BANDS, DAY_LABEL, fmtCount, fmtIndex, fmtValue, PARTITION_LABEL, periodLabel, SOURCE_LABEL } from "../lib/format";
import { CENACOM, FAMILY_LABEL, rankedCounts, SEVERITY_LABEL, sourceDescription, TYPE_LABEL } from "../lib/records";
import { colorFor, inkOn, LEVEL_LABEL, type ClassBand } from "../lib/levels";
import { useQuery } from "../state/QueryContext";
import { DivergingBars, LineChart, YearSeriesChart } from "./charts";
import { Disclosure, InfoTip, Notice } from "./Controls";
import { SubtypeBars } from "./RecordBreakdown";

export const GROUP_LABEL: Record<string, string> = {
  occurrence: "Ocurrencia",
  severity: "Severidad",
  exposure: "Exposición (proxies)",
  context: "Contexto",
};

const DRIVER_LABEL: Record<string, string> = {
  population: "Población",
  transit: "Transporte público",
  street_network: "Red vial",
  crossings_signals: "Cruces y semáforos",
  prior_collisions: "Atropellos del año previo",
  activity: "Comercio y servicios",
  walkability: "Infraestructura peatonal",
  traffic: "Vías arteriales",
};

export const VARIABLE_LABEL: Record<string, string> = {
  population: "Población residente",
  transit_stops: "Paraderos",
  transit_route_km: "Rutas de transporte",
  street_km: "Calles con nombre",
  traffic_lights: "Semáforos (MINAM)",
  pedestrian_crossings: "Cruces (MINAM)",
  special_road_km: "Vías especiales",
  poi_commerce: "Comercio y servicios",
  poi_education: "Centros educativos",
  poi_health: "Centros de salud",
  osm_crossings: "Cruces peatonales",
  osm_signals: "Semáforos",
  footway_km: "Veredas y vías peatonales",
  arterial_km: "Vías arteriales",
  collector_km: "Vías colectoras",
};

interface Props {
  result: RiskResult | null;
  mapReference?: string | null;
  mapReferenceIsStreet?: boolean;
  mapReferenceIsHeat?: boolean;
  pointDistrict?: string | null;
  bands: ClassBand[];
  onClose: () => void;
  onCompareZones: () => void;
  onComparePeriods: () => void;
  onOpenCorridors: (districtId: string) => void;
  /** Results of the active period, shown as an entry point while no zone is selected. */
  periodResults?: RiskResult[];
}

export function ZonePanel({ result, bands, onClose, onCompareZones, onComparePeriods, onOpenCorridors, periodResults, mapReference, mapReferenceIsStreet, mapReferenceIsHeat, pointDistrict }: Props) {
  const q = useQuery();
  const unitId = q.selectedUnitId;
  const year = q.active.year;
  const activeId = q.periodId(q.active);
  const profileIds = (["weekday", "weekend"] as const).flatMap((d) =>
    [0, 1, 2, 3].map((b) => q.periodId({ year, dayType: d, band: b })).filter((x): x is string => !!x),
  );
  const profile = useApi((s) => api.compareTemporal(q.unitType, unitId!, profileIds, s), [unitId, q.unitType, year], !!unitId && profileIds.length >= 2);
  const explanation = useApi((s) => api.explanation(q.unitType, unitId!, s), [unitId, q.unitType], !!unitId);
  // What-if lives at district level: a cell uses its district.
  const districtId = result?.unit.district_id ?? null;
  const districtExplanation = useApi(
    (s) => api.explanation("district", districtId!, s),
    [districtId],
    !!districtId && q.unitType === "cell",
  );
  const corridors = useApi((s) => api.corridors({ districtIds: [districtId!], limit: 5 }, s), [districtId], !!districtId);
  const prov = useApi(
    (s) => api.provenance({ unitType: q.unitType, unitId: unitId!, periodId: activeId! }, s),
    [unitId, q.unitType, activeId],
    !!unitId && !!activeId,
  );

  if (!unitId) {
    return (
      <aside className="zone-panel" aria-label="Panel de zona">
        <PeriodSummary rows={periodResults ?? []} bands={bands} onPick={(id) => q.select(id)} />
      </aside>
    );
  }
  const whatif = q.unitType === "district" ? explanation.data : districtExplanation.data;
  return (
    <aside className="zone-panel" aria-label="Panel de zona">
      <section className="card">
        <div className="zone-head">
          <div>
            <h2>{result ? (result.unit.unit_type === "cell" ? `Celda ${result.unit.unit_id}` : result.unit.display_name) : unitId}</h2>
            {result && (
              <p className="muted">
                {result.unit.unit_type === "cell" ? `Distrito principal: ${result.unit.district_name}, UBIGEO ${result.unit.district_id}, 1 km²` : `Distrito, UBIGEO ${result.unit.district_id}`}
              </p>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar panel">
            <span className="close-icon" aria-hidden="true" />
          </button>
        </div>
        {result && (
          <dl className="zone-meta">
            <dt>Periodo</dt><dd>{periodLabel(result.period)}</dd>
            <dt>Partición</dt><dd>{PARTITION_LABEL[result.period.partition] ?? result.period.partition}</dd>
            <dt>Fuente</dt><dd>{sourceDescription(result.period)}</dd>
            {mapReference && <><dt>{mapReferenceIsStreet ? "Vía cercana al punto seleccionado" : "Coordenadas del punto seleccionado"}</dt><dd>{mapReference}</dd></>}
            {pointDistrict && <><dt>Distrito en el punto</dt><dd>{pointDistrict}</dd></>}
          </dl>
        )}
        {mapReference && mapReferenceIsHeat && <p className="card-note">La referencia corresponde al punto marcado. Los atropellos que se muestran abajo corresponden a su celda.</p>}
      </section>

      {result && <RiskCard result={result} bands={bands} />}
      {result && <RecordCard key={`${result.run_id}|${result.unit.unit_type}|${unitId}|${result.period.period_id}`} result={result} />}

      <section className="card">
        <header>
          <div>
            <h3>La red año a año <InfoTip text="Barras: atropellos registrados por la fuente de cada año. Línea: lo que la red esperaba registrar sin conocer ese año. Hasta 2017 la fuente es el censo de comisarías (todas las severidades); desde 2021, el ONSV (solo siniestros con fallecido)." /></h3>
            <p className="card-sub">Esperado frente a registrado, todas las franjas</p>
          </div>
        </header>
        {explanation.loading && <Notice>Cargando…</Notice>}
        {explanation.error && <Notice tone="warn">Explicación no disponible para esta corrida.</Notice>}
        {explanation.data && <YearCard e={explanation.data} year={year} onYear={(y) => q.setActive({ year: y })} />}
      </section>

      <section className="card">
        <header>
          <h3>Perfil horario {year} <InfoTip text="Índice de riesgo de la zona en cada tipo de día y franja de seis horas. Haga clic en una casilla para ver ese periodo en el mapa." /></h3>
          <span className="card-sub">índice, clic para cambiar de franja</span>
        </header>
        <table className="heat">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Tipo de día</span></th>
              {BANDS.map((b) => (
                <th key={b} scope="col">{b}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["weekday", "weekend"] as const).map((d) => (
              <tr key={d}>
                <th scope="row">{DAY_LABEL[d]}</th>
                {[0, 1, 2, 3].map((b) => {
                  const item = profile.data?.items.find((i) => i.result.period.day_type === d && i.result.period.time_band === b);
                  const idx = item?.result.risk_index ?? null;
                  const c = colorFor(idx, bands);
                  const on = q.active.dayType === d && q.active.band === b;
                  return (
                    <td key={b}>
                      <button
                        type="button"
                        className={`${on ? "on" : ""}${c ? "" : " hatch"}`}
                        style={c ? { background: c, color: inkOn(c) } : undefined}
                        aria-pressed={on}
                        aria-label={`${DAY_LABEL[d]} ${BANDS[b]}: índice ${fmtIndex(idx)}`}
                        onClick={() => q.setActive({ dayType: d, band: b })}
                      >
                        {idx === null ? "–" : Math.round(idx)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>


      {explanation.data && (
        <section className="card">
          <header>
            <div>
              <h3>Qué impulsa la estimación <InfoTip text="Cuánto cambia el riesgo estimado si un grupo de variables se reemplaza por el promedio de Lima. Positivo: ese grupo eleva el riesgo de la zona." /></h3>
              <p className="card-sub">
                Cambio en {explanation.data.attribution_year} al retirar cada grupo de variables
              </p>
            </div>
          </header>
          <DivergingBars
            items={explanation.data.attribution_groups.map((g, i) => ({ label: DRIVER_LABEL[g] ?? g, value: explanation.data!.attribution_pct[i] }))}
          />
          <p className="card-note">Asociación aprendida por la red, no causalidad.</p>
        </section>
      )}

      {explanation.data?.context_profile && explanation.data.context_profile.length > 0 && (
        <EnvironmentCard profile={explanation.data.context_profile} view={q.unitType} />
      )}
      {whatif?.whatif && whatif.whatif_factors && <WhatIfCard e={whatif} />}

      {districtId && (
        <section className="card">
          <header>
            <h3>Calles con más atropellos registrados</h3>
            <button type="button" className="link-btn" onClick={() => onOpenCorridors(districtId)}>
              Ver vías críticas
            </button>
          </header>
          {corridors.data && corridors.data.features.length === 0 && <p className="empty">Sin calles con eventos ubicados.</p>}
          <CorridorList data={corridors.data} />
        </section>
      )}

      <section className="card">
        {prov.data && (
          <Disclosure
            summary="Procedencia y limitaciones"
            items={[
              ["Corrida", prov.data.run.run_id],
              ["Dataset", prov.data.meta.run.dataset_version_id],
              ["Fuentes del periodo", prov.data.result_context?.observing_sources.map((s) => SOURCE_LABEL[s] ?? s).join(", ")],
              ...prov.data.limitations.map((l): [string, string] => [l.dimension, l.description]),
            ]}
          />
        )}
      </section>

      <div className="zone-actions">
        <button type="button" className="btn primary" onClick={onCompareZones}>Comparar zonas</button>
        <button type="button" className="btn" onClick={onComparePeriods}>Comparar periodos</button>
      </div>
    </aside>
  );
}

function RiskCard({ result, bands }: { result: RiskResult; bands: ClassBand[] }) {
  const color = colorFor(result.risk_index, bands);
  const hist = result.historical_average;
  const delta = hist && result.indicator_value !== null ? ((result.indicator_value - hist) / hist) * 100 : null;
  return (
    <section className="card">
      <header>
        <h3>Riesgo estimado <InfoTip text="Índice: posición de 0 a 100 frente a todas las zonas y periodos de referencia; 70 o más es nivel alto. Valor: la cantidad estimada que da origen al índice. Frente al contexto: 1× significa lo que predicen solo las condiciones urbanas." /></h3>
        {result.risk_level ? (
          <span className="level-chip" style={{ background: color ?? undefined, color: color ? inkOn(color) : undefined }}>
            {LEVEL_LABEL[result.risk_level]}
          </span>
        ) : (
          <span className="chip warn">Sin resultado</span>
        )}
      </header>
      <table className="panel-table static risk-table">
        <thead>
          <tr><th scope="col">Indicador</th><th scope="col" className="num">Índice</th><th scope="col" className="num">Valor</th></tr>
        </thead>
        <tbody>
          <tr title="Atropellos esperados por km² al año">
            <td>Frecuencia</td>
            <td className="num strong big">{fmtIndex(result.risk_index)}</td>
            <td className="num">{fmtValue(result.indicator_value, 3)} por km² al año</td>
          </tr>
          <tr title="Frecuencia × probabilidad de desenlace fatal de la zona">
            <td>Severidad</td>
            <td className="num strong">{result.severity.index === null ? "–" : Math.round(result.severity.index)}</td>
            <td className="num">{result.severity.value === null ? "–" : `${fmtValue(result.severity.value, 3)} fatales por km²`}</td>
          </tr>
          <tr title="Frecuencia estimada frente a la que predice solo el contexto urbano; 1× = igual. No es una tasa por peatón.">
            <td>Frente al contexto</td>
            <td className="num strong">{result.exposure.index === null ? "–" : Math.round(result.exposure.index)}</td>
            <td className="num">{result.exposure.value === null ? "–" : `${fmtValue(result.exposure.value, 2)}×`}</td>
          </tr>
        </tbody>
      </table>
      {result.risk_index !== null && (
        <>
          <div className="index-bar" aria-hidden="true">
            <div className="index-scale">
              {bands.map((b) => (
                <span key={b.min} style={{ background: b.color, flex: b.max - b.min }} />
              ))}
            </div>
            <span className="index-mark" style={{ left: `${result.risk_index}%` }} />
          </div>
          <div className="index-ticks">
            <span>0</span>
            <span>40</span>
            <span>70</span>
            <span>100</span>
          </div>
        </>
      )}
      {delta !== null && (
        <dl className="kv compact">
          <dt>Frente al histórico</dt>
          <dd>
            <b className={delta > 0 ? "delta-up" : "delta-down"}>{delta > 0 ? "+" : "−"}{fmtValue(Math.abs(delta), 0)} %</b> en la misma fuente
          </dd>
        </dl>
      )}
    </section>
  );
}

function YearCard({ e, year, onYear }: { e: Explanation; year: number; onYear: (y: number) => void }) {
  const err = useMemo(() => {
    const pairs = e.years.map((_, i) => Math.abs(e.expected_events[i] - e.observed_events[i]));
    return pairs.reduce((a, b) => a + b, 0) / Math.max(pairs.length, 1);
  }, [e]);
  return (
    <>
      <YearSeriesChart
        years={e.years}
        observed={e.observed_events}
        expected={e.expected_events}
        highlightYear={year}
        expectedLabel="Esperado por la red"
        observedLabel="Registrado"
        onSelectYear={onYear}
      />
      <dl className="kv compact">
        <dt>Error medio</dt><dd>{fmtValue(err, 2)} eventos por año</dd>
        <dt>Fuente</dt><dd>Estimación de la corrida publicada; registros CENACOM 2011–2017 y ONSV 2021–2024</dd>
      </dl>
    </>
  );
}

const VEHICLE_LABEL = {
  auto: "Auto",
  camioneta: "Camioneta",
  combi_minibus: "Combi o minibús",
  bus: "Bus",
  carga: "Carga",
  moto: "Moto",
  mototaxi: "Mototaxi",
  bicicleta: "Bicicleta o triciclo",
  no_identificado: "No identificado",
};
export const FACTOR_LABEL = {
  velocidad: "Exceso de velocidad",
  conductor_alcohol: "Conductor ebrio",
  conductor_conducta: "Conducta del conductor",
  peaton_conducta: "Conducta del peatón",
  peaton_alcohol: "Peatón ebrio",
  senalizacion: "Señalización defectuosa",
  iluminacion: "Falta de iluminación",
  via_mal_estado: "Vía en mal estado",
  vehiculo: "Falla o carga del vehículo",
  clima: "Clima",
  otro: "Otro",
  sin_causa: "Sin causa registrada",
};
const SERVICE_LABEL = { publico: "Público", particular: "Particular", carga: "Carga", no_identificado: "No identificado" };

const PAGE_SIZE = 10;
const PRECISION: Record<string, string> = {
  point: "Punto registrado", intersection: "Cruce identificado", street: "Vía identificada, cuadra sin confirmar",
  district: "Solo distrito",
};

function RecordCard({ result }: { result: RiskResult }) {
  const b = result.breakdown;
  const total = result.observed.events;
  const isCell = result.unit.unit_type === "cell";
  const [offset, setOffset] = useState<number | null>(null);
  const summary = useApi((signal) => api.observedCases(
    result.unit.unit_type, result.unit.unit_id, result.period.period_id, 0, 0, signal,
  ), []);
  const page = useApi((signal) => api.observedCases(
    result.unit.unit_type, result.unit.unit_id, result.period.period_id, PAGE_SIZE, offset ?? 0, signal,
  ), [offset], offset !== null);
  const details = summary.data?.run_id === result.run_id ? summary.data : null;
  const cases = page.data?.run_id === result.run_id && !page.loading ? page.data.cases : [];
  const counts = details?.by_type ?? b?.type;
  const legacy = !details?.by_type;
  return (
    <section className="card">
      <header>
        <div>
          <h3>Atropellos registrados</h3>
          <p className="card-sub">{periodLabel(result.period)}</p>
        </div>
        <span className="kpi-value">{fmtCount(total)}</span>
      </header>
      <p className="card-note">{sourceDescription(result.period)}. {isCell
        ? "Conteo asignado a la celda. Una vía o un cruce puede contribuir a varias celdas."
        : "Conteo distrital. Incluye casos ubicados únicamente por distrito."}</p>
      {isCell && result.period.year >= 2011 && result.period.year <= 2014
        && result.period.observing_sources.includes(CENACOM) && (
        <p className="card-note">En estos años, CENACOM identifica el distrito de la comisaría. Consulte el registro distrital.</p>
      )}
      {counts && total !== null ? (
        <>
          <p className="field-label">Subtipos más frecuentes</p>
          {total > 0 && <p className="muted small">Base del desglose: {fmtCount(total)} {total === 1 ? "atropello asignado" : "atropellos asignados"}.</p>}
          <SubtypeBars counts={counts} total={total} limit={3} legacy={legacy} />
          {rankedCounts(counts).length > 3 && (
            <Disclosure summary="Ver desglose completo"><SubtypeBars counts={counts} total={total} legacy={legacy} /></Disclosure>
          )}
        </>
      ) : <p className="card-note">Desglose de subtipos sin datos para este corte.</p>}
      {b && total !== null && total > 0 && (
        <Disclosure className="record-extra" summary="Severidad, vehículos, servicio y factores">
          <Breakdown title="Severidad" data={b.severity} labels={SEVERITY_LABEL} color="#bf3a2e" hideZero />
          {b.vehicle && <Breakdown title="Vehículo (participaciones asignadas)" data={b.vehicle} labels={VEHICLE_LABEL} color="var(--chart-3)" hideZero />}
          {b.service && <Breakdown title="Servicio (participaciones asignadas)" data={b.service} labels={SERVICE_LABEL} color="var(--chart-1)" hideZero />}
          {b.factor && <Breakdown title="Factores registrados (un caso puede tener varios)" data={b.factor} labels={FACTOR_LABEL} color="#5b6472" hideZero />}
          <dl className="kv compact">
            {result.observed.pedestrians_injured !== null && <><dt>Peatones lesionados</dt><dd>{fmtCount(result.observed.pedestrians_injured)}</dd></>}
            {result.observed.pedestrians_deceased !== null && <><dt>Peatones fallecidos</dt><dd>{fmtCount(result.observed.pedestrians_deceased)}</dd></>}
          </dl>
        </Disclosure>
      )}
      {(details?.total_cases ?? 0) > 0 && (
        <button className="btn" type="button" aria-expanded={offset !== null} onClick={() => setOffset(offset === null ? 0 : null)}>
          {offset === null ? (isCell ? "Ver registros ubicables" : "Ver registros del distrito") : "Ocultar registros"}
        </button>
      )}
      {(details?.status === "unpublished" || summary.error) && <p className="card-note">Detalle de registros individuales no disponible.</p>}
      {offset !== null && (
        <div aria-live="polite">
          {page.loading && <p>Cargando registros…</p>}
          {page.error && <Notice tone="error">No se pudo cargar esta página de registros.</Notice>}
          <ul className="case-list">
            {cases.map((row, i) => (
              <li key={offset + i}>
                <strong>{TYPE_LABEL[row.type] ?? row.type}, {row.severity === "fatal_incident" ? "Siniestro con fallecido" : SEVERITY_LABEL[row.severity] ?? "Severidad sin clasificar"}</strong>
                <span className="muted">{PRECISION[row.precision] ?? "Precisión sin dato"}{row.location_basis === "station_proxy" ? " de la comisaría" : ""}</span>
                {row.streets.length > 0 && <span>{row.streets.join(" con ")}</span>}
                <span className="muted">{FAMILY_LABEL[row.family] ?? row.family}{isCell && row.weight !== 1 && `, aporte a la celda: ${fmtValue(row.weight, 3)}`}</span>
              </li>
            ))}
          </ul>
          {(details?.total_cases ?? 0) > PAGE_SIZE && <div className="case-pages">
            <button className="btn" type="button" disabled={offset === 0 || page.loading} onClick={() => setOffset(offset - PAGE_SIZE)}>Anterior</button>
            <span>Página {offset / PAGE_SIZE + 1}</span>
            <button className="btn" type="button" disabled={offset + PAGE_SIZE >= (details?.total_cases ?? 0) || page.loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Siguiente</button>
          </div>}
        </div>
      )}
    </section>
  );
}

function Breakdown<K extends string>({ title, data, labels, color, hideZero = false }: { title: string; data: Record<K, number>; labels: Record<K, string>; color: string; hideZero?: boolean }) {
  const entries = (Object.entries(data) as [K, number][]).filter(([, v]) => !hideZero || v > 0);
  const max = Math.max(...entries.map(([, v]) => v), 1);
  return (
    <div>
      <p className="field-label">{title}</p>
      {entries.map(([k, v]) => (
        <div key={k} className="bar-row" style={{ gridTemplateColumns: "96px 1fr 34px" }}>
          <span className="small">{labels[k] ?? k}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ left: 0, width: `${(v / max) * 100}%`, background: color }} />
          </span>
          <span className="num small">{fmtCount(v)}</span>
        </div>
      ))}
    </div>
  );
}

const ENV_LABEL: Record<string, [string, string]> = {
  signals_per_street_km: ["Semáforos", "por km de vía"],
  crossings_per_street_km: ["Cruces peatonales", "por km de vía"],
  footway_per_street_km: ["Veredas y vías peatonales", "km por km de vía"],
  arterial_km_per_km2: ["Vías arteriales", "km por km²"],
  commerce_per_km2: ["Comercio y servicios", "por km²"],
  schools_per_km2: ["Centros educativos", "por km²"],
  health_per_km2: ["Centros de salud", "por km²"],
  transit_stops_per_km2: ["Paraderos", "por km²"],
  population_per_km2: ["Población", "hab. por km²"],
};

/** Pre-existing urban conditions of the zone against the rest of Lima (D-12). */
function EnvironmentCard({ profile, view }: { profile: [string, number, number][]; view: string }) {
  const tag = (p: number) => (p < 25 ? "bajo" : p > 75 ? "alto" : "medio");
  return (
    <section className="card">
      <header>
        <div>
          <h3>Entorno de la zona <InfoTip text="Condiciones urbanas que lee la red. La marca indica la posición de la zona frente al resto de Lima: bajo es el cuarto inferior y alto el cuarto superior." /></h3>
          <p className="card-sub">
            Posición frente a {view === "cell" ? "las 2 899 celdas" : "los 43 distritos"} de Lima
          </p>
        </div>
      </header>
      {profile.map(([id, value, pct]) => {
        const [label, unit] = ENV_LABEL[id] ?? [id, ""];
        return (
          <div key={id} className="env-row">
            <span className="small">{label}</span>
            <span className="env-track" aria-hidden="true">
              <span className="env-mark" style={{ left: `${pct}%` }} />
            </span>
            <span className="small num" title={`Percentil ${pct.toFixed(0)} en Lima`}>
              {fmtValue(value, value >= 100 ? 0 : 2)} {unit}, <b>{tag(pct)}</b>
            </span>
          </div>
        );
      })}
      <p className="card-note">Bajo y alto: cuartil inferior y superior. Fuente: OpenStreetMap (extracto 2026), MINAM GeoServidor (2021) y WorldPop (población del año).</p>
    </section>
  );
}

function WhatIfCard({ e }: { e: Explanation }) {
  const vars = Object.keys(e.whatif!);
  const [variable, setVariable] = useState(vars.includes("poi_commerce") ? "poi_commerce" : vars[0]);
  const factors = e.whatif_factors!;
  const [fi, setFi] = useState(factors.indexOf(1));
  const curve = e.whatif![variable];
  const change = curve[fi];
  return (
    <section className="card">
      <header>
        <div>
          <h3>Simular contexto del distrito <InfoTip text="Multiplica una variable en todas las celdas del distrito y muestra cómo responde la red. Describe la sensibilidad del modelo, no el efecto de una obra real." /></h3>
          <p className="card-sub">Respuesta de la red al multiplicar una variable</p>
        </div>
      </header>
      <label className="field-label" htmlFor="whatif-var">Variable</label>
      <select id="whatif-var" className="select" value={variable} onChange={(ev) => setVariable(ev.target.value)}>
        {vars.map((v) => (
          <option key={v} value={v}>{VARIABLE_LABEL[v] ?? v}</option>
        ))}
      </select>
      <label className="field-label" htmlFor="whatif-factor" style={{ marginTop: 10, display: "block" }}>
        Factor: <b>{factors[fi]}×</b> el valor actual
      </label>
      <input id="whatif-factor" type="range" min={0} max={factors.length - 1} step={1} value={fi} onChange={(ev) => setFi(Number(ev.target.value))} />
      <p style={{ margin: "8px 0" }}>
        Riesgo estimado del distrito:{" "}
        <b className={change > 0 ? "delta-up" : change < 0 ? "delta-down" : ""}>
          {change > 0 ? "+" : ""}
          {fmtValue(change, 1)} %
        </b>
      </p>
      <LineChart
        series={[{ name: VARIABLE_LABEL[variable] ?? variable, color: "var(--chart-1)", points: factors.map((f, i) => [f, curve[i]]) }]}
        height={130}
        xLabel="factor sobre el valor actual"
        xFormat={(v) => `${v}×`}
        yFormat={(v) => `${v.toFixed(0)} %`}
        marker={{ x: factors[fi], label: "" }}
      />
      <p className="card-note">Las demás variables se mantienen. Describe al modelo, no recomienda intervenciones.</p>
    </section>
  );
}

function CorridorList({ data }: { data: CorridorCollection | null }) {
  if (!data) return null;
  return (
    <ul className="ranked-list">
      {data.features.map((f) => (
        <li key={f.id}>
          <span>
            <b>{f.properties.street}</b>
            <span className="muted small"> {fmtValue(f.properties.length_km, 1)} km</span>
          </span>
          <span className="num">{fmtCount(f.properties.events)} eventos</span>
        </li>
      ))}
    </ul>
  );
}

/** Entry point while no zone is selected: level distribution and the highest-risk zones. */
function PeriodSummary({ rows, bands, onPick }: { rows: RiskResult[]; bands: ClassBand[]; onPick: (id: string) => void }) {
  const q = useQuery();
  const scored = rows.filter((r) => r.risk_index !== null);
  const top = [...scored].sort((a, b) => (b.risk_index ?? 0) - (a.risk_index ?? 0)).slice(0, 10);
  const levels = (["high", "medium", "low"] as const).map((l) => ({ l, n: scored.filter((r) => r.risk_level === l).length }));
  const cell = q.unitType === "cell";
  return (
    <>
      <section className="card">
        <header>
          <h2>Resumen del periodo</h2>
        </header>
        <p className="panel-text">{periodLabel({ year: q.active.year, day_type: q.active.dayType, time_band: q.active.band })}. Seleccione una zona en el mapa o en la lista para ver su detalle.</p>
        {scored.length > 0 && (
          <div className="level-bar" role="img" aria-label={levels.map((x) => `${LEVEL_LABEL[x.l]}: ${x.n}`).join(", ")}>
            {levels.map((x) => (
              <span key={x.l} style={{ flex: x.n, background: colorFor(x.l === "high" ? 85 : x.l === "medium" ? 55 : 20, bands) ?? undefined }} title={`${LEVEL_LABEL[x.l]}: ${x.n}`} />
            ))}
          </div>
        )}
        <dl className="kv compact">
          {levels.map((x) => (
            <Fragment key={x.l}>
              <dt>{LEVEL_LABEL[x.l]}</dt>
              <dd>{fmtCount(x.n)} {cell ? "celdas" : "distritos"}</dd>
            </Fragment>
          ))}
        </dl>
      </section>
      {top.length > 0 && (
        <section className="card">
          <header>
            <h2>{cell ? "Celdas" : "Distritos"} con mayor riesgo</h2>
          </header>
          <table className="panel-table">
            <thead>
              <tr><th scope="col">{cell ? "Celda" : "Distrito"}</th><th scope="col" className="num">Índice</th><th scope="col">Nivel</th></tr>
            </thead>
            <tbody>
              {top.map((r) => (
                <tr key={r.unit.unit_id} onClick={() => onPick(r.unit.unit_id)}>
                  <td>
                    <button type="button" className="link-btn" onClick={(e) => { e.stopPropagation(); onPick(r.unit.unit_id); }}>
                      {cell ? r.unit.unit_id : r.unit.display_name}
                    </button>
                    {cell && <span className="sub">{r.unit.district_name}</span>}
                  </td>
                  <td className="num strong">{fmtIndex(r.risk_index)}</td>
                  <td><span className="swatch" style={{ background: colorFor(r.risk_index, bands) ?? undefined }} /> {r.risk_level ? LEVEL_LABEL[r.risk_level] : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
