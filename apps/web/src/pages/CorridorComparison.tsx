import { useId, useMemo, useState, type ReactNode } from "react";

import { api } from "../api/client";
import type { CorridorCollection, CorridorProps, Meta, UnitCollection } from "../api/types";
import { useApi } from "../api/useApi";
import { COMPARISON_COLORS, ComparisonBars, LETTERS } from "../components/ComparisonBars";
import { Disclosure, Notice, Segmented } from "../components/Controls";
import { SubtypeBars } from "../components/RecordBreakdown";
import { compatibleCorridorYears, corridorMeasure, type CorridorCut } from "../lib/corridorComparison";
import { exportCsv } from "../lib/export";
import { BANDS, DAY_LABEL, fmtCount, fmtValue } from "../lib/format";
import { FAMILY_LABEL, FAMILY_SCOPE, sourceDescription } from "../lib/records";
import { useQuery } from "../state/QueryContext";
import { CorridorMap } from "./CorridorsPage";

const ALL = "all";
const name = (c: CorridorProps) => `${c.street}, ${c.district_name}`;

export function CorridorComparison({ districts, initial, meta, modes }: { districts: UnitCollection; initial: CorridorProps | null; meta: Meta; modes: ReactNode }) {
  const q = useQuery();
  const [mode, setMode] = useState<"year" | "street">("year");
  const [a, setA] = useState(initial?.corridor_id ?? "");
  const [b, setB] = useState("");
  const [yearA, setYearA] = useState(q.years.at(-2) ?? q.active.year);
  const [yearB, setYearB] = useState(q.years.at(-1) ?? q.active.year);
  const [slot, setSlot] = useState(ALL);
  const resultA = useApi((s) => api.corridors({ corridorId: a, minEvents: 0 }, s), [a], !!a);
  const resultB = useApi((s) => api.corridors({ corridorId: b, minEvents: 0 }, s), [b], mode === "street" && !!b);
  const collectionA = resultA.data?.features[0]?.id === a ? resultA.data : null;
  const collectionB = mode === "street" && resultB.data?.features[0]?.id === b ? resultB.data : null;
  const featureA = collectionA?.features[0];
  const featureB = mode === "street" ? collectionB?.features[0] : featureA;
  const map = useMemo<CorridorCollection | null>(() => {
    if (!collectionA || !featureA) return collectionB;
    return { ...collectionA, features: featureB && featureB.id !== featureA.id ? [featureA, featureB] : [featureA] };
  }, [collectionA, collectionB, featureA, featureB]);
  const colors = useMemo(() => new Map([
    ...(featureA ? [[featureA.id, COMPARISON_COLORS[0]] as const] : []),
    ...(mode === "street" && featureB && featureB.id !== featureA?.id ? [[featureB.id, COMPARISON_COLORS[1]] as const] : []),
  ]), [featureA, featureB, mode]);
  const joint = !!featureA?.properties.by_cut && !!featureB?.properties.by_cut;
  const [dayType, band] = joint && slot !== ALL ? slot.split("|") : [];
  const years = Array.from({ length: (q.years.at(-1) ?? yearB) - (q.years[0] ?? yearA) + 1 }, (_, i) => (q.years[0] ?? yearA) + i);
  const samples = featureA && featureB && collectionA && (mode === "year" || collectionB?.run_id === collectionA.run_id)
    ? [featureA, featureB].map(({ properties }, i) => {
      const year = i === 0 || mode === "street" ? yearA : yearB;
      const period = q.periods.find((p) => p.year === year);
      const cut: CorridorCut = { year, dayType, band: band === undefined ? undefined : +band };
      const sources = period?.observing_sources.filter(Boolean) ?? [];
      const measure = corridorMeasure(properties, cut, collectionA.coverage ?? {}, collectionA.located_years ?? null, sources);
      return {
        ...measure, sources, year, name: name(properties), id: properties.corridor_id, km: properties.length_km,
        label: dayType ? `${year}, ${DAY_LABEL[dayType as keyof typeof DAY_LABEL]}, ${BANDS[Number(band)]}` : `${year}, todas las franjas`,
        source: measure.windows.length
          ? measure.windows.map(([family, [start, end]]) =>
            `${FAMILY_LABEL[family] ?? family}, ${FAMILY_SCOPE[family] ?? "registro observado"}, ${start} a ${end}`).join(" / ")
          : period ? sourceDescription(period) : "Sin fuente de eventos",
      };
    }) : [];
  const [left, right] = samples;
  const distinct = mode === "street" ? !!a && !!b && a !== b : yearA !== yearB;
  const comparable = distinct && left && right && left.count !== null && right.count !== null
    && compatibleCorridorYears(left.year, right.year, left.sources, right.sources, left.windows, right.windows);

  return (
    <>
      <aside className="rail" aria-label="Comparar vías">
        <h2 className="rail-title">Comparar</h2>
        {modes}
        <Segmented label="Corte" value={mode} options={[
          { value: "year", label: "Una vía entre años" },
          { value: "street", label: "Dos vías en un corte" },
        ]} onChange={setMode} />
        <CorridorPicker districts={districts} label={mode === "year" ? "Vía" : "Vía A"} id={a} onChange={setA} initial={initial} />
        {mode === "street" && <CorridorPicker districts={districts} label="Vía B" id={b} onChange={setB} />}
        <YearPicker label={mode === "street" ? "Año de ambas vías" : "Año A"} years={years} year={yearA} onChange={setYearA} />
        {mode === "year" && <YearPicker label="Año B" years={years} year={yearB} onChange={setYearB} />}
        <label className="field-label" htmlFor="corridor-slot">Tipo de día y franja</label>
        <select className="select" id="corridor-slot" disabled={!joint} value={joint ? slot : ALL} onChange={(e) => setSlot(e.target.value)}>
          <option value={ALL}>Año completo</option>
          {Object.entries(DAY_LABEL).flatMap(([key, label]) => BANDS.map((hours, i) => (
            <option key={`${key}|${i}`} value={`${key}|${i}`}>{label}, {hours}</option>
          )))}
        </select>
        {featureA && featureB && !joint && <p className="muted small">Solo hay totales anuales disponibles para estas vías.</p>}
      </aside>
      <main className={`comparison-scroll${left && right ? "" : " comparison-pick"}`}>
        <section className="comparison-summary">
          <h2>{mode === "year" && featureA ? name(featureA.properties) : "Comparación de vías"}</h2>
          {!left || !right ? <p>Elija {mode === "street" ? "dos vías" : "una vía"} para consultar su historial.</p> : (
            <>
              <p className="comparison-headline">{comparable
                ? `Eventos asignados: ${fmtCount(left.count)} → ${fmtCount(right.count)}`
                : "Registros asignados por corte"}</p>
              <div className="comparison-cards">
                {samples.map((r, i) => (
                  <article key={i} className="comparison-card">
                    <strong><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {r.label}</strong>
                    <p>{r.name}, {fmtValue(r.km, 3)} km</p>
                    <p>{r.source}</p>
                    <b>{r.count === null ? "Sin dato" : `${fmtCount(r.count)} eventos asignados`}</b>
                    {r.status === "no_locations" && <p>Sin cobertura de ubicación vial para este año.</p>}
                    {r.status === "available" && r.count === null && <p>La publicación no informa un total para este tramo y corte.</p>}
                  </article>
                ))}
              </div>
              {!distinct ? <Notice>Elija {mode === "street" ? "dos vías distintas" : "dos años distintos"}.</Notice>
                : !comparable && <Notice tone="warn">La variación de conteos requiere datos en ambos cortes y cobertura equivalente.</Notice>}
              <p className="muted small">Los cruces aportan medio evento por vía. Los puntos se pueden asociar por proximidad.</p>
            </>
          )}
          {(resultA.error || resultB.error) && <Notice tone="error">{resultA.error?.message ?? resultB.error?.message}</Notice>}
        </section>
        <div className="map-area comparison-map"><CorridorMap data={map} scope={districts} colors={colors} /></div>
        {comparable && (
          <ComparisonBars metric="observed" title="Eventos asignados por km (sin ajuste)"
            rows={samples.map((s) => ({ label: mode === "street" ? s.name : s.label, value: s.count === null ? null : s.count / s.km }))}
            max={Math.max(...samples.map((s) => (s.count ?? 0) / s.km))}
            format={(v) => fmtValue(v, 3)} />
        )}
        {samples.length > 0 && (
          <section className="comparison-details">
            <Disclosure summary="Subtipos asignados por corte">
            <div className="comparison-cards">
              {samples.map((r, i) => (
                <article key={i}>
                  <h3><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {r.name}</h3>
                  {r.counts && r.count !== null
                    ? <SubtypeBars counts={r.counts} total={r.count} />
                    : <p className="muted small">Desglose sin datos para este corte.</p>}
                </article>
              ))}
            </div>
            </Disclosure>
            <button type="button" className="btn" onClick={() => exportCsv("rap-lm-comparar-vias", samples, [
              { header: "corridor_id", value: (row) => row.id },
              { header: "via_distrito", value: (row) => row.name },
              { header: "corte", value: (row) => row.label },
              { header: "procedencia", value: (row) => row.source },
              { header: "longitud_km", value: (row) => row.km },
              { header: "eventos_asignados", value: (row) => row.count },
              { header: "eventos_por_km", value: (row) => row.count === null ? null : row.count / row.km },
              { header: "subtipos", value: (row) => row.counts ? JSON.stringify(row.counts) : null },
            ], meta, "Comparación de vías")}>Exportar CSV</button>
            <div className="comparison-table-wrap">
              <table className="data-table">
                <caption>Valores por tramo y corte</caption>
                <thead><tr><th>Vía</th><th>Corte</th><th>Longitud (km)</th><th>Eventos asignados</th><th>Eventos / km (sin ajuste)</th></tr></thead>
                <tbody>{samples.map((r, i) => (
                  <tr key={i}>
                    <th scope="row">{LETTERS[i]}, {r.name}</th><td>{r.label}</td><td>{fmtValue(r.km, 3)}</td>
                    <td>{fmtCount(r.count)}</td><td>{fmtValue(r.count === null ? null : r.count / r.km, 3)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

function YearPicker({ label, years, year, onChange }: { label: string; years: number[]; year: number; onChange: (value: number) => void }) {
  const id = useId();
  return <>
    <label className="field-label" htmlFor={id}>{label}</label>
    <select id={id} className="select" value={year} onChange={(e) => onChange(+e.target.value)}>
      {years.map((y) => <option key={y} value={y}>{y}</option>)}
    </select>
  </>;
}

function CorridorPicker({ districts, id, label, initial, onChange }: {
  districts: UnitCollection; id: string; label: string; initial?: CorridorProps | null; onChange: (id: string) => void;
}) {
  const districtInput = useId();
  const corridorInput = useId();
  const [district, setDistrict] = useState(initial?.district_id ?? districts.features[0]?.properties.unit_id ?? "");
  const data = useApi((s) => api.corridors({ districtIds: [district], limit: 2000, minEvents: 0 }, s), [district], !!district);
  const items = (data.data?.features ?? []).map((f) => f.properties)
    .filter((f) => f.district_id === district)
    .sort((a, b) => a.street.localeCompare(b.street, "es"));
  if (initial?.corridor_id === id && !items.some((c) => c.corridor_id === id)) items.unshift(initial);
  return <div className="corridor-picker">
    <label className="field-label" htmlFor={districtInput}>Distrito, {label}</label>
    <select className="select" id={districtInput} value={district} onChange={(e) => { setDistrict(e.target.value); onChange(""); }}>
      {districts.features.map((f) => <option key={f.properties.unit_id} value={f.properties.unit_id}>{f.properties.display_name}</option>)}
    </select>
    <label className="field-label" htmlFor={corridorInput}>{label}</label>
    <select className="select" id={corridorInput} value={id} onChange={(e) => onChange(e.target.value)}>
      <option value="">{data.loading ? "Cargando vías…" : "Elija un tramo"}</option>
      {items.map((c) => <option key={c.corridor_id} value={c.corridor_id}>{name(c)}</option>)}
    </select>
    {data.error && <p className="muted small">No se pudieron consultar las vías de este distrito.</p>}
    {!data.loading && !data.error && items.length === 0 && <p className="muted small">Sin tramos publicados en este distrito.</p>}
  </div>;
}
