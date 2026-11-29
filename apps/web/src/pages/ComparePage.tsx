// Comparators (RF-05, RF-06; HU-12, HU-17..HU-21). Spatial comparison always
// uses the shared active period, so changing it updates the comparison too.

import { useMemo, useState } from "react";
import type { Map as LeafletMap } from "leaflet";

import { api } from "../api/client";
import type { Comparison, CorridorProps, Meta, Period, RiskResult, UnitCollection } from "../api/types";
import { useApi } from "../api/useApi";
import { Disclosure, Notice, PeriodPicker, Segmented } from "../components/Controls";
import { COMPARISON_COLORS, ComparisonBars, LETTERS } from "../components/ComparisonBars";
import { SubtypeBars } from "../components/RecordBreakdown";
import { RiskMap } from "../components/RiskMap";
import { BANDS, DAY_LABEL, fmtCount, fmtIndex, fmtValue, periodLabel } from "../lib/format";
import { classBands, colorFor, LEVEL_LABEL, type ClassBand } from "../lib/levels";
import { MAX_COMPARE, useQuery, type PeriodKey } from "../state/QueryContext";
import { exportCsv } from "../lib/export";
import { observedPeriodsComparable, sourceDescription } from "../lib/records";
import { CorridorComparison } from "./CorridorComparison";

interface Props {
  units: UnitCollection;
  districts: UnitCollection;
  meta: Meta;
  corridor: CorridorProps | null;
}

export function ComparePage({ units, districts, meta, corridor }: Props) {
  const q = useQuery();
  const bands = useMemo(() => classBands(meta.legend), [meta.legend]);
  const modes = <Segmented
    label="Modo"
    value={q.compareMode}
    options={[
      { value: "spatial", label: "Zonas en un periodo" },
      { value: "temporal", label: "Zona entre periodos" },
      { value: "corridors", label: "Vías" },
    ]}
    onChange={q.setCompareMode}
  />;
  if (q.compareMode === "corridors") {
    return (
      <div className="workspace compare">
        <CorridorComparison districts={districts} initial={corridor} meta={meta} modes={modes} />
      </div>
    );
  }
  const spatial = q.compareMode === "spatial";
  return (
    <div className="workspace compare">
      <aside className="rail" aria-label="Comparar">
        <h2 className="rail-title">Comparar</h2>
        {modes}
        <Segmented
          label="Unidad de análisis"
          value={q.unitType}
          options={[
            { value: "cell", label: "Celda de 1 km" },
            { value: "district", label: "Distrito" },
          ]}
          onChange={q.setUnitType}
          hint="Celdas y distritos usan escalas distintas: no se comparan entre sí."
        />
        {spatial ? <SpatialControls units={units} districts={districts} /> : <TemporalControls units={units} districts={districts} />}
      </aside>
      {spatial ? <SpatialView units={units} districts={districts} bands={bands} />
        : <TemporalView units={units} districts={districts} bands={bands} />}
    </div>
  );
}

// ------------------------------------------------------------------ spatial
function SpatialControls({ districts, units }: { districts: UnitCollection; units: UnitCollection }) {
  const q = useQuery();
  return (
    <>
      <PeriodPicker
        years={q.years}
        value={q.active}
        onChange={q.setActive}
        title={<p className="field-label">Periodo, el mismo para todas</p>}
      />
      <div className="zones">
        <p className="field-label">
          Zonas <span className="muted">{q.compareUnitIds.length} de {MAX_COMPARE}</span>
        </p>
        <ol className="zone-list">
          {q.compareUnitIds.map((id, i) => (
            <li key={id}>
              <span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span>
              <span className="zone-name">{unitName(id, q.unitType, q.unitType === "cell" ? units : districts)}</span>
              <button type="button" className="icon-btn" aria-label={`Quitar ${id}`} onClick={() => q.removeCompareUnit(id)}>
                <span className="close-icon" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
        {q.compareUnitIds.length < MAX_COMPARE && q.unitType === "district" && (
          <select
            className="select"
            aria-label="Añadir distrito"
            value=""
            onChange={(e) => e.target.value && q.addCompareUnit(e.target.value)}
          >
            <option value="">+ Añadir distrito</option>
            {districts.features
              .filter((f) => !q.compareUnitIds.includes(f.properties.unit_id))
              .sort((a, b) => a.properties.display_name.localeCompare(b.properties.display_name, "es"))
              .map((f) => (
                <option key={f.properties.unit_id} value={f.properties.unit_id}>
                  {f.properties.display_name}
                </option>
              ))}
          </select>
        )}
        <p className="muted small">Haga clic en el mapa para añadir {q.unitType === "cell" ? "una celda" : "un distrito"}.</p>
      </div>
    </>
  );
}

function SpatialView({ units, districts, bands }: { units: UnitCollection; districts: UnitCollection; bands: ClassBand[] }) {
  const q = useQuery();
  const periodId = q.periodId(q.active);
  const cmp = useApi(
    (s) => api.compareSpatial(q.unitType, q.compareUnitIds, periodId!, s),
    [q.unitType, q.compareUnitIds.join(), periodId],
    !!periodId && q.compareUnitIds.length >= 2,
  );
  const map = useApi(
    (s) => api.risk({ periodId: periodId!, unitType: q.unitType }, s),
    [periodId, q.unitType],
    !!periodId,
  );
  const results = useMemo(() => toMap(map.data?.data, periodId), [map.data, periodId]);
  const comparison = cmp.data?.items.length === q.compareUnitIds.length
    && cmp.data.items.every(({ result }, i) => result.period.period_id === periodId && result.unit.unit_id === q.compareUnitIds[i])
    ? cmp.data : null;
  const first = comparison?.items[0].result;
  const largest = comparison?.items.filter((item) => item.result.risk_index !== null)
    .sort((a, b) => (b.result.risk_index ?? -1) - (a.result.risk_index ?? -1))[0];
  const labels = useMemo(() => new Map(q.compareUnitIds.map((id, i) => [id, LETTERS[i]])), [q.compareUnitIds]);

  return (
    <main className={`comparison-scroll${comparison ? "" : " comparison-pick"}`}>
      <section className="comparison-summary">
        <h2>Zonas en un periodo</h2>
        <p>{keyLabel(q.active)}{first && `, ${sourceDescription(first.period)}`}</p>
        {q.compareUnitIds[0] && <p>Referencia A <strong>{unitName(q.compareUnitIds[0], q.unitType, q.unitType === "cell" ? units : districts)}</strong></p>}
        {comparison?.comparable && largest && <p className="comparison-headline">
          Mayor índice estimado: {displayName(largest.result)}, {fmtIndex(largest.result.risk_index)} de 100
        </p>}
        {q.compareUnitIds.length < 2 && <Notice>Elija al menos dos zonas para comparar.</Notice>}
        {cmp.error && <Notice tone="error">{cmp.error.message}</Notice>}
      </section>
      <div className="map-area comparison-map">
        <div className="map-chip">
          <strong>{periodId ? periodLabel({ year: q.active.year, day_type: q.active.dayType, time_band: q.active.band }) : "Periodo sin resultados"}</strong>
          <span className="muted small">Mismo periodo, corrida y escala para todas las zonas</span>
        </div>
        <RiskMap
          units={q.unitType === "cell" ? units : districts}
          outline={q.unitType === "cell" ? districts : undefined}
          scope={districts}
          results={results}
          bands={bands}
          selected={q.compareUnitIds}
          labels={labels}
          reference={q.compareUnitIds[0]}
          focus={q.compareUnitIds[0]}
          onSelect={q.addCompareUnit}
          ariaLabel="Mapa para elegir zonas a comparar"
        />
      </div>
      <ComparisonMapKey bands={bands} />
      {comparison && <>
        <ComparisonBars title="Índice estimado, escala común de 0 a 100" max={100}
          rows={comparison.items.map(({ result }) => ({ label: displayName(result), value: result.risk_index }))}
          format={fmtIndex} />
        <ComparisonBars metric="observed" title={q.unitType === "cell" ? "Atropellos registrados asignados a cada celda" : "Atropellos registrados por distrito"}
          max={Math.max(...comparison.items.map(({ result }) => result.observed.events ?? 0))}
          rows={comparison.items.map(({ result }) => ({ label: displayName(result), value: result.observed.events }))}
          format={fmtCount} />
        <ZoneDetails cmp={comparison} bands={bands} />
      </>}
    </main>
  );
}

function ZoneDetails({ cmp, bands }: { cmp: Comparison; bands: ClassBand[] }) {
  const temporal = cmp.mode === "temporal";
  return (
    <section className="comparison-details">
      {cmp.items.some(({ result }) => result.risk_index === null) && <Notice tone="warn">Los valores sin estimación quedan fuera de las diferencias del índice.</Notice>}
      <button className="btn" type="button" onClick={() => exportCsv("rap-lm-comparar-zonas", cmp.items, [
        { header: "zona", value: ({ result }) => displayName(result) },
        { header: "periodo", value: ({ result }) => result.period.period_id },
        { header: "procedencia", value: ({ result }) => sourceDescription(result.period) },
        { header: "indice_estimado", value: ({ result }) => result.risk_index },
        { header: "diferencia_indice", value: ({ index_difference }) => index_difference },
        { header: "observados", value: ({ result }) => result.observed.events },
        { header: "subtipos", value: ({ result }) => result.breakdown ? JSON.stringify(result.breakdown.type) : null },
      ], cmp.meta, "Comparación de zonas")}>Exportar CSV</button>
      <div className="comparison-table-wrap">
      <table className="data-table">
        <caption>Valores de la comparación</caption>
        <thead>
          <tr>
            <th scope="col">{temporal ? "Periodo" : "Zona"}</th>
            <th scope="col">Índice</th>
            <th scope="col">Nivel</th>
            <th scope="col">Dif. índice con A</th>
            <th scope="col">Prom. histórico</th>
            <th scope="col">Atropellos registrados</th>
          </tr>
        </thead>
        <tbody>
          {cmp.items.map((it, i) => (
            <tr key={it.result.unit.unit_id}>
              <th scope="row">
                <span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {temporal ? periodLabel(it.result.period) : displayName(it.result)}
              </th>
              <td className="num">{fmtValue(it.result.risk_index, 4)}</td>
              <td>
                <LevelTag result={it.result} bands={bands} />
              </td>
              <td className="num">{i === 0 ? "—" : it.index_difference === null ? "Sin dato" : signed(it.index_difference, 4)}</td>
              <td className="num">{fmtValue(it.result.historical_average)}</td>
              <td className="num">{fmtCount(it.result.observed.events)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <Disclosure summary="Subtipos y denominadores del registro">
        <div className="comparison-cards">
          {cmp.items.map(({ result }, i) => (
            <article key={i}>
              <h3><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {temporal ? periodLabel(result.period) : displayName(result)}</h3>
              <p className="muted small subtype-context">{result.observed.events === null ? "Sin datos de registro"
                : `${fmtCount(result.observed.events)} ${result.observed.events === 1 ? "registro" : "registros"} ${result.unit.unit_type === "cell" ? "en la celda" : "del distrito"}`}</p>
              {result.breakdown && result.observed.events !== null
                ? <SubtypeBars counts={result.breakdown.type} total={result.observed.events} legacy />
                : <p className="muted small">Subtipos sin datos.</p>}
            </article>
          ))}
        </div>
      </Disclosure>
    </section>
  );
}

// ------------------------------------------------------------------ temporal
function TemporalControls({ units, districts }: { units: UnitCollection; districts: UnitCollection }) {
  const q = useQuery();
  const options = q.unitType === "district" ? districts.features : [];
  return (
    <>
      <label className="field-label" htmlFor="temporal-unit">
        Zona
      </label>
      {q.unitType === "district" ? (
        <select
          id="temporal-unit"
          className="select"
          value={q.temporalUnitId ?? ""}
          onChange={(e) => q.setTemporalUnit(e.target.value || null)}
        >
          <option value="">Elija un distrito</option>
          {options
            .slice()
            .sort((a, b) => a.properties.display_name.localeCompare(b.properties.display_name, "es"))
            .map((f) => (
              <option key={f.properties.unit_id} value={f.properties.unit_id}>
                {f.properties.display_name}
              </option>
            ))}
        </select>
      ) : (
        <p id="temporal-unit">
          {q.temporalUnitId ? `Celda ${unitName(q.temporalUnitId, "cell", units)}` : "Haga clic en una celda del mapa."}
        </p>
      )}
      <p className="muted small">La geometría y la definición del índice no cambian entre periodos.</p>
      <PeriodPicker years={q.years} value={q.periodA} onChange={q.setPeriodA} title={<p className="field-label"><span className="badge">A</span> Periodo A</p>} />
      <PeriodPicker years={q.years} value={q.periodB} onChange={q.setPeriodB} title={<p className="field-label"><span className="badge">B</span> Periodo B</p>} />
    </>
  );
}

function TemporalView({ units, districts, bands }: { units: UnitCollection; districts: UnitCollection; bands: ClassBand[] }) {
  const q = useQuery();
  const idA = q.periodId(q.periodA);
  const idB = q.periodId(q.periodB);
  const unitId = q.temporalUnitId;
  const geo = q.unitType === "cell" ? units : districts;
  const mapA = useApi((s) => api.risk({ periodId: idA!, unitType: q.unitType }, s), [idA, q.unitType], !!idA);
  const mapB = useApi((s) => api.risk({ periodId: idB!, unitType: q.unitType }, s), [idB, q.unitType], !!idB);
  const cmp = useApi(
    (s) => api.compareTemporal(q.unitType, unitId!, [idA!, idB!], s),
    [unitId, idA, idB, q.unitType],
    !!unitId && !!idA && !!idB && idA !== idB,
  );
  const [peers] = useState(() => new Set<LeafletMap>());
  const sameSlot = q.periodA.dayType === q.periodB.dayType && q.periodA.band === q.periodB.band;
  const resA = useMemo(() => toMap(mapA.data?.data, idA), [mapA.data, idA]);
  const resB = useMemo(() => toMap(mapB.data?.data, idB), [mapB.data, idB]);
  const comparison = cmp.data?.items[0]?.result.unit.unit_id === unitId
    && cmp.data.items[0].result.period.period_id === idA && cmp.data.items[1]?.result.period.period_id === idB
    ? cmp.data : null;
  const [a, b] = comparison?.items.map((item) => item.result) ?? [];
  const delta = comparison?.comparable ? comparison.items[1].index_difference : null;
  const observedComparable = a && b && a.observed.events !== null && b.observed.events !== null
    && observedPeriodsComparable(a.period, b.period);
  const selected = useMemo(() => unitId ? [unitId] : [], [unitId]);

  return (
    <main className={`comparison-scroll${a && b ? "" : " comparison-pick"}`}>
      <section className="comparison-summary">
        <h2>{unitId ? unitName(unitId, q.unitType, geo) : "Zona entre periodos"}</h2>
        {!unitId && <Notice>Elija una zona para comparar entre periodos.</Notice>}
        {idA && idA === idB && <Notice tone="warn">Elija dos periodos distintos.</Notice>}
        {cmp.error && <Notice tone="error">{cmp.error.message}</Notice>}
        {a && b && <p className="comparison-headline">{delta == null
          ? "Variación del índice sin datos"
          : `Índice estimado: ${fmtIndex(a.risk_index)} a ${fmtIndex(b.risk_index)} (${signed(delta)} puntos)`}</p>}
        <div className="comparison-cards">
          {[q.periodA, q.periodB].map((key, i) => {
            const period = q.periods.find((p) => p.period_id === q.periodId(key));
            const row = i === 0 ? a : b;
            return <article className="comparison-card" key={i}>
              <strong><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {keyLabel(key)}</strong>
              <p>{period ? sourceDescription(period) : "Sin fuente publicada para este periodo"}</p>
              {row && <b>{fmtCount(row.observed.events)}{row.observed.events !== null && (q.unitType === "cell" ? " eventos asignados a la celda" : " atropellos registrados")}</b>}
            </article>;
          })}
        </div>
        {a && b && !observedComparable && <p className="comparison-note">
          {a.period.observing_sources.join() !== b.period.observing_sources.join()
            ? "Los conteos observados tienen fuentes y coberturas distintas. La variación mostrada corresponde al índice estimado."
            : "Los conteos de estos cortes requieren la misma cobertura, tipo de día y franja para comparar su variación."}
        </p>}
        {!sameSlot && <p className="muted small">A y B usan franjas o tipos de día distintos.</p>}
      </section>
      <div className="twin-maps">
        {[{ key: q.periodA, res: resA }, { key: q.periodB, res: resB }].map((item, i) => (
          <div key={i} className="map-area comparison-map">
            <div className="map-chip">
              <span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {keyLabel(item.key)}
            </div>
            <RiskMap
              units={geo}
              outline={q.unitType === "cell" ? districts : undefined}
              scope={districts}
              results={item.res}
              bands={bands}
              selected={selected}
              focus={i === 0 ? unitId : undefined}
              sync={peers}
              onSelect={q.setTemporalUnit}
              ariaLabel={`Mapa del periodo ${LETTERS[i]}`}
            />
          </div>
        ))}
      </div>
      <ComparisonMapKey bands={bands} synchronized />
      {comparison && <>
        {unitId && <div className="comparison-cards comparison-series">
          <AnnualSeries unitId={unitId} cut={q.periodA} highlights={sameSlot ? [q.periodA.year, q.periodB.year] : [q.periodA.year, null]} />
          {!sameSlot && <AnnualSeries unitId={unitId} cut={q.periodB} highlights={[null, q.periodB.year]} />}
        </div>}
        <div className="comparison-metrics">
        <ComparisonBars title="Índice estimado (0 a 100)" max={100}
          rows={comparison.items.map(({ result }) => ({ label: periodLabel(result.period), value: result.risk_index }))}
          format={fmtIndex} />
        {observedComparable && <ComparisonBars metric="observed" title="Atropellos registrados, misma cobertura"
          rows={comparison.items.map(({ result }) => ({ label: periodLabel(result.period), value: result.observed.events }))}
          max={Math.max(a.observed.events ?? 0, b.observed.events ?? 0)} format={fmtCount} />}
        </div>
        <ZoneDetails cmp={comparison} bands={bands} />
      </>}
    </main>
  );
}

function ComparisonMapKey({ bands, synchronized = false }: { bands: ClassBand[]; synchronized?: boolean }) {
  return <div className="comparison-map-key" aria-label="Leyenda de comparación">
    <span>{synchronized ? "Mapas sincronizados, " : ""}Índice estimado</span>
    {bands.map((band) => (
      <span key={band.min} title={LEVEL_LABEL[band.level]}>
        <i className="swatch" style={{ background: band.color }} /> {band.min}–{band.max < 100 ? band.max - 1 : 100}
      </span>
    ))}
    <span><i className="swatch hatch" /> Sin resultado</span>
  </div>;
}

function AnnualSeries({ unitId, cut, highlights }: { unitId: string; cut: PeriodKey; highlights: (number | null)[] }) {
  const q = useQuery();
  const periods = q.periods.filter((p) => p.day_type === cut.dayType && p.time_band === cut.band);
  const ids = periods.map((p) => p.period_id);
  const data = useApi((s) => api.compareTemporal(q.unitType, unitId, ids, s), [unitId, q.unitType, ids.join()], ids.length >= 2);
  const matching = data.data?.items.every(({ result }, i) =>
    result.unit.unit_id === unitId && result.period.period_id === ids[i]);
  const items = matching ? data.data?.items : null;
  const first = q.years[0];
  const last = q.years.at(-1) ?? first;
  const points = Array.from({ length: last - first + 1 }, (_, i) => {
    const year = first + i;
    return { year, item: items?.find(({ result }) => result.period.year === year)?.result };
  });
  const gaps = points.filter(({ year }) => !periods.some((p) => p.year === year)).map(({ year }) => year);
  const x = (year: number) => 28 + (year - first) * 498 / Math.max(last - first, 1);
  const y = (value: number) => 108 - value * 0.92;
  const shareSource = (a: Period, b: Period) => a.observing_sources.join() === b.observing_sources.join();
  return (
    <section>
      <h3>Serie anual del índice</h3>
      <p className="muted small">{DAY_LABEL[cut.dayType]}, {BANDS[cut.band]}</p>
      {data.error && <Notice tone="warn">Serie anual no disponible.</Notice>}
      {data.loading && <p>Cargando serie…</p>}
      <div className="annual-series-content">
      {items && <svg viewBox="0 0 550 132" className="series" role="img" aria-label="Índice anual de 0 a 100, con los periodos elegidos resaltados">
        {[0, 50, 100].map((value) => <g key={value}>
          <line x1={28} x2={526} y1={y(value)} y2={y(value)} stroke="#ddd" strokeDasharray="3 3" />
          <text x={1} y={y(value) + 3} fontSize="10">{value}</text>
        </g>)}
        {points.map(({ year, item }, i) => {
          const prev = points[i - 1]?.item;
          const value = item?.risk_index;
          const marks = highlights.flatMap((marked, j) => year === marked ? [j] : []);
          return <g key={year}>
            {prev?.risk_index != null && item && value != null && shareSource(prev.period, item.period) &&
              <line x1={x(year - 1)} x2={x(year)} y1={y(prev.risk_index)} y2={y(value)} stroke="#545962" strokeWidth="1.5" />}
            {value != null && <circle cx={x(year)} cy={y(value)} r={marks.length ? 5 : 3}
              fill={marks.length ? COMPARISON_COLORS[marks[0]] : "#545962"} />}
            {value != null && marks.map((mark, j) => (
              <text key={mark} x={x(year) + j * 12} y={y(value) - 8} textAnchor="middle" fontSize="10" fill={COMPARISON_COLORS[mark]}>{LETTERS[mark]}</text>
            ))}
            <text x={x(year)} y={126} textAnchor="middle" fontSize="9" fill={item ? "#494e55" : "#777"}>{year}</text>
          </g>;
        })}
      </svg>}
      <div className="annual-series-notes">
      {gaps.length > 0 && <p className="muted small">Años sin datos: {gaps.join(", ")}.</p>}
      {new Set(periods.map((p) => p.observing_sources.join())).size > 1 && (
        <p className="muted small">La línea se interrumpe al cambiar de fuente.</p>
      )}
      {periods.some((p) => p.year === 2017 && sourceDescription(p).includes("enero–junio")) && (
        <p className="muted small">CENACOM 2017 cubre enero–junio.</p>
      )}
      </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ helpers
function LevelTag({ result, bands }: { result: RiskResult; bands: ClassBand[] }) {
  if (!result.risk_level) return <span>Sin resultado</span>;
  const c = colorFor(result.risk_index, bands)!;
  return (
    <span className="level-tag">
      <span className="swatch" style={{ background: c }} aria-hidden="true" />
      {LEVEL_LABEL[result.risk_level].toLowerCase()}
    </span>
  );
}

const toMap = (rows: RiskResult[] | undefined, id: string | null) => new Map((rows ?? []).filter((r) => r.period.period_id === id).map((r) => [r.unit.unit_id, r]));
const signed = (v: number, digits = 0) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmtValue(Math.abs(v), digits)}`;
const keyLabel = (key: PeriodKey) => `${key.year}, ${DAY_LABEL[key.dayType].toLowerCase()}, ${BANDS[key.band]}`;
const displayName = (r: RiskResult) =>
  r.unit.unit_type === "cell" ? `Celda ${r.unit.unit_id}, ${r.unit.district_name}` : r.unit.display_name;

function unitName(id: string, unitType: string, coll: UnitCollection): string {
  const f = coll.features.find((x) => x.properties.unit_id === id);
  if (!f) return id;
  return unitType === "cell" ? `${id}, ${f.properties.district_name}` : f.properties.display_name;
}
