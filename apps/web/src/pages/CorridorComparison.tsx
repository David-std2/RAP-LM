import { useId, useMemo, useState, type ReactNode } from "react";

import { api } from "../api/client";
import type { CorridorCollection, CorridorProps, Meta, UnitCollection } from "../api/types";
import { useApi } from "../api/useApi";
import { COMPARISON_COLORS, ComparisonBars, LETTERS } from "../components/ComparisonBars";
import { Disclosure, InfoTip, Notice, Segmented } from "../components/Controls";
import { SubtypeBars } from "../components/RecordBreakdown";
import { compatibleCorridorYears, corridorMeasure, type CorridorCut } from "../lib/corridorComparison";
import { exportCsv } from "../lib/export";
import { BANDS, DAY_LABEL, fmtCount, fmtValue } from "../lib/format";
import { FAMILY_LABEL, FAMILY_SCOPE, sourceDescription } from "../lib/records";
import { useQuery } from "../state/QueryContext";
import { CorridorMap } from "./CorridorsPage";

const ALL = "all";
const countLabel = (count: number | null) => count === null
  ? "Sin dato"
  : `${fmtCount(count)} ${count === 1 ? "atropello asignado" : "atropellos asignados"}`;
const name = (c: CorridorProps) => `${c.street}, ${c.district_name}`;

export function CorridorComparison({ districts, initial, meta, modes }: { districts: UnitCollection; initial: CorridorProps | null; meta: Meta; modes: ReactNode }) {
  const q = useQuery();
  const [mode, setMode] = useState<"year" | "street">("year");
  const [a, setA] = useState(initial?.corridor_id ?? "");
  const [b, setB] = useState("");
  const [yearA, setYearA] = useState(q.years.at(-2) ?? q.active.year);
  const [yearB, setYearB] = useState(q.years.at(-1) ?? q.active.year);
  const [separateYears, setSeparateYears] = useState(false);
  const sharedYear = mode === "street" && !separateYears;
  const [slot, setSlot] = useState(ALL);
  const [mapDistrict, setMapDistrict] = useState(initial?.district_id ?? "");
  const [mapTarget, setMapTarget] = useState<"a" | "b">("a");
  const candidates = useApi(
    (signal) => api.corridors({ districtIds: mapDistrict ? [mapDistrict] : undefined, limit: mapDistrict ? 2000 : 300, minEvents: 0 }, signal),
    [mapDistrict],
  );
  const resultA = useApi((s) => api.corridors({ corridorId: a, minEvents: 0 }, s), [a], !!a);
  const resultB = useApi((s) => api.corridors({ corridorId: b, minEvents: 0 }, s), [b], mode === "street" && !!b);
  const collectionA = resultA.data?.features[0]?.id === a ? resultA.data : null;
  const collectionB = mode === "street" && resultB.data?.features[0]?.id === b ? resultB.data : null;
  const featureA = collectionA?.features[0];
  const featureB = mode === "street" ? collectionB?.features[0] : featureA;
  function selectOnMap(id: string) {
    if (mode === "year" || mapTarget === "a") {
      if (mode === "street" && id === b) return;
      setA(id);
      if (mode === "street") setMapTarget("b");
    } else if (id !== a) {
      setB(id);
    }
  }

  const colors = useMemo(() => new Map([
    ...(featureA ? [[featureA.id, COMPARISON_COLORS[0]] as const] : []),
    ...(mode === "street" && featureB && featureB.id !== featureA?.id ? [[featureB.id, COMPARISON_COLORS[1]] as const] : []),
  ]), [featureA, featureB, mode]);
  const joint = !!featureA?.properties.by_cut && !!featureB?.properties.by_cut;
  const [dayType, band] = joint && slot !== ALL ? slot.split("|") : [];
  const years = Array.from({ length: (q.years.at(-1) ?? yearB) - (q.years[0] ?? yearA) + 1 }, (_, i) => (q.years[0] ?? yearA) + i);
  const samples = featureA && featureB && collectionA && (mode === "year" || collectionB?.run_id === collectionA.run_id)
    ? [featureA, featureB].map(({ properties }, i) => {
      const year = i === 0 || sharedYear ? yearA : yearB;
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
          { value: "street", label: "Dos vías" },
        ]} onChange={(value) => { setMode(value); setMapTarget(a ? "b" : "a"); }} />
        <label className="field-label" htmlFor="corridor-map-district">Distrito en el mapa</label>
        <select className="select" id="corridor-map-district" value={mapDistrict} onChange={(e) => setMapDistrict(e.target.value)}>
          <option value="">Toda Lima (hasta 300 vías)</option>
          {districts.features.map(({ properties }) => <option key={properties.unit_id} value={properties.unit_id}>{properties.display_name}</option>)}
        </select>
        {mode === "street" && <Segmented label="Vía que cambiará con el próximo clic" value={mapTarget} options={[
          { value: "a", label: "Vía A" }, { value: "b", label: "Vía B" },
        ]} onChange={setMapTarget} />}
        {(featureA || (mode === "street" && featureB)) && <ol className="zone-list" aria-label="Vías seleccionadas">
          {[featureA, ...(mode === "street" ? [featureB] : [])].map((feature, i) => feature && <li key={LETTERS[i]}>
            <span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span>
            <span className="zone-name">{name(feature.properties)}</span>
            <button type="button" className="icon-btn" aria-label={`Quitar vía ${LETTERS[i]}`}
              onClick={() => { (i === 0 ? setA : setB)(""); setMapTarget(i === 0 ? "a" : "b"); }}>
              <span className="close-icon" aria-hidden="true" />
            </button>
          </li>)}
        </ol>}
        <Disclosure summary="Buscar una vía por nombre">

        <CorridorPicker districts={districts} label={mode === "year" ? "Vía" : "Vía A"} id={a} onChange={setA} initial={featureA?.properties ?? initial} />
        {mode === "street" && <CorridorPicker districts={districts} label="Vía B" id={b} onChange={setB} initial={featureB?.properties} />}
        </Disclosure>
        {mode === "street" && <label className="corridor-year-toggle">
          <input type="checkbox" checked={separateYears} onChange={(e) => setSeparateYears(e.target.checked)} />
          Elegir un año por vía
        </label>}
        <YearPicker label={sharedYear ? "Año de ambas vías" : "Año A"} years={years} year={yearA} onChange={setYearA} />
        {!sharedYear && <YearPicker label="Año B" years={years} year={yearB} onChange={setYearB} />}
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
          {!left || !right ? <p>Seleccione {mode === "street" ? "las vías A y B" : "una vía"} en el mapa para consultar su historial.</p> : (
            <>
              <p className="comparison-headline">{comparable
                ? mode === "year" ? `Atropellos asignados: de ${fmtCount(left.count)} a ${fmtCount(right.count)}`
                  : `Atropellos asignados: A ${fmtCount(left.count)}, B ${fmtCount(right.count)}`
                : "Atropellos asignados por corte"} <InfoTip label="Cómo se asignan los atropellos a una vía" text="Se cuentan atropellos registrados que se pudieron asociar al tramo. Un cruce aporta medio atropello a cada vía. Un punto puede asociarse por proximidad." /></p>
              <div className="comparison-cards">
                {samples.map((r, i) => (
                  <article key={i} className="comparison-card">
                    <strong><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {r.label}</strong>
                    <p>{r.name}, {fmtValue(r.km, 3)} km</p>
                    <p>{r.source}</p>
                    <b>{countLabel(r.count)}</b>
                    {r.status === "no_locations" && <p>Sin cobertura de ubicación vial para este año.</p>}
                    {r.status === "available" && r.count === null && <p>La publicación no informa un total para este tramo y corte.</p>}
                  </article>
                ))}
              </div>
              {!distinct ? <Notice>Elija {mode === "street" ? "dos vías distintas" : "dos años distintos"}.</Notice>
                : !comparable && <p className="comparison-note">La variación de conteos requiere datos en ambos cortes y cobertura equivalente.</p>}

            </>
          )}
          {(resultA.error || resultB.error) && <Notice tone="error">{resultA.error?.message ?? resultB.error?.message}</Notice>}
        </section>
        <div className="map-area comparison-map">
          <div className="map-chip">{mode === "year" ? (a ? "Haz clic para cambiar la vía" : "Elige una vía en el mapa") : `El próximo clic cambia la vía ${mapTarget.toUpperCase()}`}</div>
          <CorridorMap data={candidates.loading ? null : candidates.data} scope={districts} colors={colors}
            onSelect={selectOnMap} ariaLabel="Mapa para seleccionar vías" />
          {candidates.loading && <div className="map-loading">Cargando vías</div>}
          {candidates.error && <Notice tone="error">No se pudieron cargar las vías del mapa.</Notice>}
        </div>
        {left && right && <div className="twin-maps corridor-result-maps">
          {[featureA, featureB].map((feature, i) => {
            if (!feature || !collectionA) return null;
            const sample = samples[i];
            const tag = LETTERS[i];
            const sideColor = new Map([[feature.id, COMPARISON_COLORS[i]]]);
            const data: CorridorCollection = { ...collectionA, features: [feature] };
            return <div className="map-area comparison-map" key={tag}>
              <div className="map-chip"><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{tag}</span>
                {sample.year}: {countLabel(sample.count)}
              </div>
              <CorridorMap data={data} scope={districts} colors={sideColor} ariaLabel={`Mapa de la vía en el corte ${tag}`} />
            </div>;
          })}
        </div>}
        {comparable && (
          <ComparisonBars metric="observed" title="Atropellos asignados por km (sin ajuste)"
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
                <thead><tr><th>Vía</th><th>Corte</th><th>Longitud (km)</th><th>Atropellos asignados</th><th>Atropellos / km (sin ajuste)</th></tr></thead>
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
  const [searchDistrict, setDistrict] = useState(districts.features[0]?.properties.unit_id ?? "");
  const district = id && initial?.corridor_id === id ? initial.district_id : searchDistrict;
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
