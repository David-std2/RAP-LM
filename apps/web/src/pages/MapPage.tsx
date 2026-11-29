// Map workspace: EP-01 (map, legend, view), EP-02 (zone panel), EP-03 (period,
// filters). Filters are applied by the API (RF-04); units outside the filtered
// subset are drawn faded, units without result are hatched (HU-21). The area
// outside the 43 districts is dimmed so the scope is unambiguous (RG-01).

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LatLng } from "leaflet";

import { api } from "../api/client";
import type { Legend as LegendDto, MapReference, RiskLevel, RiskResult, UnitCollection } from "../api/types";
import { useApi } from "../api/useApi";
import { Disclosure, FilterChips, Notice, OptionList, PeriodPicker, SearchSelect, Segmented } from "../components/Controls";
import { HeatMap } from "../components/HeatMap";
import { Legend } from "../components/Legend";
import { RiskMap } from "../components/RiskMap";
import { ZonePanel } from "../components/ZonePanel";
import { BANDS, DAY_LABEL, fmtCount, fmtIndex, fmtNumber, fmtValue, periodLabel } from "../lib/format";
import { classBands, colorFor, LEVEL_LABEL } from "../lib/levels";
import { heatLegend } from "../lib/heatSurface";
import { ALL_LEVELS, useQuery } from "../state/QueryContext";

type MapLayer = "risk" | "record" | "influence";
type MapView = "cells" | "districts" | "heat";
const DENSITY_RAMP = ["#F6DFC4", "#EDB97F", "#D9822B", "#A8561A", "#6B3410"];
const HOT_RAMP = { 0: "#493BC5", 0.2: "#344BE3", 0.35: "#10C8F0", 0.5: "#17E653", 0.65: "#F5ED21", 0.76: "#FF8C12", 0.88: "#F02010", 1: "#B91008" };
const INFLUENCE_RAMP = ["#A3DED8", "#65C9C0", "#27A99D", "#087D74", "#064C45"];
const HEAT_GRADIENT: Record<MapLayer, Record<number, string>> = {
  risk: HOT_RAMP,
  record: HOT_RAMP,
  influence: { 0: "#E6F6F4", 0.2: INFLUENCE_RAMP[0], 0.4: INFLUENCE_RAMP[1], 0.6: INFLUENCE_RAMP[2], 0.8: INFLUENCE_RAMP[3], 1: INFLUENCE_RAMP[4] },
};

/** Quantile cut points of the non-zero recorded density (events per km2) of the period. */
function quantileCuts(rows: RiskResult[]): number[] {
  const d = rows
    .map((r) => (r.observed.events ?? 0) / Math.max(r.unit.area_km2, 0.1))
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  if (!d.length) return [0, 0, 0, 0];
  return [0.2, 0.4, 0.6, 0.8].map((p) => d[Math.min(d.length - 1, Math.floor(p * d.length))]);
}

interface Props {
  units: UnitCollection;
  districts: UnitCollection;
  legend: LegendDto;
  goCompare: (mode: "spatial" | "temporal") => void;
  goCorridors: (districtId: string) => void;
}

export function MapPage({ units, districts, legend, goCompare, goCorridors }: Props) {
  const q = useQuery();
  const bands = useMemo(() => classBands(legend), [legend]);
  const periodId = q.periodId(q.active);
  const [hover, setHover] = useState<{ id: string; lat?: number; lng?: number } | null>(null);
  const [pin, setPin] = useState<{ id: string; lat: number; lng: number } | null>(null);
  const coordinate = pin?.id === q.selectedUnitId ? pin : null;
  const cursor = hover?.lat !== undefined && hover.lng !== undefined ? { lat: hover.lat, lng: hover.lng } : null;
  const selection = useMemo(() => q.selectedUnitId ? [q.selectedUnitId] : [], [q.selectedUnitId]);
  const samePoint = !!coordinate && cursor?.lat === coordinate.lat && cursor?.lng === coordinate.lng;
  const pinnedRef = useMapReference(coordinate, periodId, 0);
  const hoverReference = useMapReference(samePoint ? null : cursor, periodId, 400);
  const hoveredRef = samePoint ? pinnedRef : hoverReference;
  const point = (id: string, loc: LatLng) => ({ id, lat: +loc.lat.toFixed(5), lng: +loc.lng.toFixed(5) });
  const hoverUnit = (id: string | null, loc: LatLng | null) =>
    setHover(id ? (loc ? point(id, loc) : { id }) : null);
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState("");
  const [layer, setLayer] = useState<MapLayer>("risk");
  const [heat, setHeat] = useState(false);
  const [heatContours, setHeatContours] = useState(true);
  const view: MapView = heat ? "heat" : q.unitType === "cell" ? "cells" : "districts";
  const changeView = (v: MapView) => {
    setHeat(v === "heat");
    const unit = v === "districts" ? "district" : "cell";
    if (q.unitType !== unit) q.setUnitType(unit);
  };

  const risk = useApi(
    (s) => api.risk({ periodId: periodId!, unitType: q.unitType, districtIds: q.districtIds, levels: q.levels }, s),
    [periodId, q.unitType, q.districtIds.join(), q.levels.join()],
    !!periodId,
  );
  // Same period one year earlier: the tooltip shows how the network's estimate moved.
  const prevPeriodId = q.periodId({ ...q.active, year: q.active.year - 1 });
  const prevRisk = useApi(
    (s) => api.risk({ periodId: prevPeriodId!, unitType: q.unitType }, s),
    [prevPeriodId, q.unitType],
    !!prevPeriodId && layer === "risk",
  );
  const prevIndex = useMemo(
    () => new Map((prevRisk.data?.data ?? []).map((r) => [r.unit.unit_id, r.risk_index] as [string, number | null])),
    [prevRisk.data],
  );
  // The selected unit is fetched on its own so it stays visible even when filtered out (HU-08).
  const selected = useApi(
    (s) => api.risk({ periodId: periodId!, unitType: q.unitType, unitId: q.selectedUnitId! }, s),
    [periodId, q.unitType, q.selectedUnitId],
    !!periodId && !!q.selectedUnitId,
  );

  // Grad-CAM map of the selected unit, precomputed offline.
  const explanation = useApi(
    (s) => api.explanation(q.unitType, q.selectedUnitId!, s),
    [q.unitType, q.selectedUnitId],
    !!q.selectedUnitId && layer === "influence",
  );
  const results = useMemo(() => new Map((risk.data?.data ?? []).map((r) => [r.unit.unit_id, r] as [string, RiskResult])), [risk.data]);
  const visible = useMemo(() => new Set(results.keys()), [results]);
  const filtersOn = q.levels.length > 0 || q.districtIds.length > 0;
  const densityCuts = useMemo(() => quantileCuts(risk.data?.data ?? []), [risk.data]);
  const activeExplanation = explanation.data?.unit_id === q.selectedUnitId && explanation.data?.unit_type === q.unitType
    ? explanation.data : null;
  const influence = useMemo(
    () => new Map((activeExplanation?.saliency ?? []).map(([u, w]) => [u, w] as [string, number])),
    [activeExplanation],
  );
  const influenceStatus = !q.selectedUnitId
    ? "Seleccione una zona: el mapa muestra qué celdas pesaron en su estimación."
    : explanation.loading
      ? "Cargando explicación…"
      : influence.size > 0
        ? `Celdas que más pesaron en la estimación de ${q.selectedUnitId} para 2024, todas las franjas.`
        : "Sin explicación para esta zona. Disponible en los 43 distritos y las 400 celdas de mayor riesgo de 2024.";
  const influenceRank = useMemo(
    () => new Map([...influence.entries()].sort((a, b) => b[1] - a[1]).map(([u], i) => [u, i + 1] as [string, number])),
    [influence],
  );
  const maxDensity = useMemo(
    () => Math.max(...(risk.data?.data ?? []).map((r) => (r.observed.events ?? 0) / Math.max(r.unit.area_km2, 0.1)), 0.0001),
    [risk.data],
  );
  const heatWeight = useCallback(
    (id: string): number => {
      if (layer === "influence") return influence.get(id) ?? 0;
      const r = results.get(id);
      if (!r) return 0;
      if (layer === "record") return Math.sqrt(((r.observed.events ?? 0) / Math.max(r.unit.area_km2, 0.1)) / maxDensity);
      return r.risk_index === null ? 0 : r.risk_index / 100;
    },
    [layer, results, influence, maxDensity],
  );
  // With the Grad-CAM layer the grid is drawn in the district view too: a click
  // on a cell then selects its district, which keeps the district explanation.
  const geometryById = useMemo(() => new Map([...units.features, ...districts.features]
    .map(({ properties }) => [properties.unit_id, properties])), [units, districts]);
  const cellDistrict = useMemo(
    () => new Map(units.features.map((f) => [f.properties.unit_id, f.properties.district_id])),
    [units],
  );
  const selectUnit = useCallback(
    (id: string, loc?: LatLng) => {
      const selection = q.unitType === "district" && layer === "influence" ? (cellDistrict.get(id) ?? id) : id;
      setPin(loc ? point(selection, loc) : null);
      q.select(selection);
    },
    [q, layer, cellDistrict],
  );
  const colorize = useCallback(
    (id: string): string | null => {
      if (layer === "record") {
        const r = results.get(id);
        if (!r) return null;
        const d = (r.observed.events ?? 0) / Math.max(r.unit.area_km2, 0.1);
        if (d <= 0) return "#F4F3EF";
        return DENSITY_RAMP[densityCuts.filter((c) => d > c).length];
      }
      const w = influence.get(id);
      if (w === undefined) return "#F4F3EF";
      return INFLUENCE_RAMP[Math.min(4, Math.floor(w * 5))];
    },
    [layer, results, densityCuts, influence],
  );
  const counts = risk.data?.counts;
  const hoverResult = hover ? results.get(hover.id) : undefined;
  const hovered = hoverResult?.period.period_id === periodId ? hoverResult : undefined;
  const hoverUnitInfo = hover ? geometryById.get(hover.id) : undefined;
  const districtOptions = useMemo(
    () => districts.features.map((f) => ({ id: f.properties.unit_id, name: f.properties.display_name })).sort((a, b) => a.name.localeCompare(b.name, "es")),
    [districts],
  );

  const searchKey = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toUpperCase();
  const searchTerm = searchKey(search);
  const cellSuggestions = /^F[0-9]/.test(searchTerm)
    ? units.features.map((f) => f.properties.unit_id).filter((id) => id.startsWith(searchTerm)).slice(0, 20)
    : [];

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchTerm) return;
    const cell = units.features.find((f) => f.properties.unit_id === searchTerm);
    const matches = districtOptions.filter((d) => searchKey(d.name).includes(searchTerm));
    const district = matches.find((d) => searchKey(d.name) === searchTerm) ?? (matches.length === 1 ? matches[0] : null);
    if (!cell && !district) {
      setSearchError(matches.length > 1 ? "Elige un distrito de la lista." : "No se encontró ese distrito o celda.");
      return;
    }
    setSearchError("");
    setPin(null);
    if (cell) {
      if (q.unitType !== "cell") q.setUnitType("cell");
      q.select(cell.properties.unit_id);
    } else if (district) {
      changeView("districts");
      q.select(district.id);
    }
  }

  return (
    <div className="workspace">
      <aside className="rail" aria-label="Consulta">
        <div>
          <h2 className="rail-title">Riesgo por zona y periodo</h2>
        </div>
        <form className="search-row" onSubmit={onSearch} role="search">
          <label htmlFor="unit-search" className="field-label">Ir a una zona</label>
          <div className="search-inline">
            <input id="unit-search" className="input" list="unit-search-options" value={search}
              onChange={(e) => { setSearch(e.target.value); setSearchError(""); }}
              placeholder="Distrito o código de celda" autoComplete="off" />
            <datalist id="unit-search-options">
              {districtOptions.map((d) => <option key={d.id} value={d.name} />)}
              {cellSuggestions.map((id) => <option key={id} value={id} />)}
            </datalist>
            <button type="submit" className="btn">Ir</button>
          </div>
          {searchError && <p role="status" className="muted small">{searchError}</p>}
        </form>
        <h3 className="rail-group">Qué ver</h3>
        <Segmented<MapView>
          label="Vista"
          value={view}
          options={[
            { value: "cells", label: "Malla 1 km" },
            { value: "districts", label: "Distritos" },
            { value: "heat", label: "Calor" },
          ]}
          onChange={changeView}
          hint="Malla: celdas de 1 km con las que trabaja la red. Distritos: valores agregados. Calor: superficie continua. Haz clic para fijar una referencia del lugar y consultar los registros de su celda."
        />
        <OptionList<MapLayer>
          label="Qué mostrar"
          hint="Riesgo estimado: índice de 0 a 100 calculado por la red para el periodo. Atropellos registrados: lo que anotaron las fuentes, sin modelo. Grad-CAM: qué celdas usó la red para estimar la zona elegida."
          value={layer}
          onChange={setLayer}
          options={[
            { value: "risk", label: "Riesgo estimado", description: "Índice de la red CNN-RNN para el periodo" },
            { value: "record", label: "Atropellos registrados", description: "Densidad observada en las fuentes" },
            { value: "influence", label: "Grad-CAM", description: "Qué zonas pesan en la estimación de la zona elegida" },
          ]}
        />
        <h3 className="rail-group">Periodo</h3>
        <div className="rail-block">
          <PeriodPicker years={q.years} value={q.active} onChange={q.setActive} />
          {!periodId && <Notice tone="warn">Este periodo no tiene resultados publicados.</Notice>}
        </div>
        <h3 className="rail-group">Filtros</h3>
        <div className="rail-block">
          <FilterChips<RiskLevel>
            label="Filtrar por nivel"
            hint="Bajo: índice menor que 40. Medio: de 40 a 69. Alto: 70 o más. Los umbrales son fijos y se definieron antes de evaluar el modelo."
            selected={q.levels}
            onToggle={q.toggleLevel}
            items={ALL_LEVELS.map((level) => {
              const band = legend.bands.find((b) => b.level === level)!;
              return {
                value: level,
                label: LEVEL_LABEL[level],
                count: counts?.[level],
                swatch: <span className="swatch" style={{ background: colorFor(band.max_index - 1, bands)! }} aria-hidden="true" />,
              };
            })}
          />
          <SearchSelect
            label="Filtrar por distrito"
            options={districtOptions}
            value={q.districtIds[0] ?? null}
            onChange={(id) => q.setDistricts(id ? [id] : [])}
            placeholder="Escriba un distrito"
          />
          {filtersOn ? (
            <div className="active-filters" aria-live="polite">
              <span>
                Mostrando {q.levels.map((l) => LEVEL_LABEL[l].toLowerCase()).join(" y ") || "todos los niveles"} en{" "}
                {q.districtIds.length ? districtOptions.find((d) => d.id === q.districtIds[0])?.name : "los 43 distritos"}
              </span>
              <button type="button" className="btn small" onClick={q.clearFilters}>Quitar filtros</button>
            </div>
          ) : (
            counts && (
              <p className="rail-summary">
                {fmtNumber(counts.high + counts.medium + counts.low)} {q.unitType === "cell" ? "celdas" : "distritos"} con resultado
                {counts.no_result > 0 && `, ${counts.no_result} sin resultado`}
              </p>
            )
          )}
        </div>
      </aside>

      <main className="map-area">
        {risk.error && <Notice tone="error">No se pudo cargar el riesgo: {risk.error.message}</Notice>}
        {view === "heat" ? (
          <HeatMap
            cells={units}
            scope={districts}
            weight={heatWeight}
            gradient={HEAT_GRADIENT[layer]}
            version={`${layer}|${periodId}|${q.selectedUnitId}|${risk.data ? "1" : "0"}|${explanation.data ? "1" : "0"}`}
            selected={q.selectedUnitId}
            point={coordinate}
            showRiskContours={layer === "risk" && heatContours}
            onSelect={selectUnit}
            onHover={hoverUnit}
          />
        ) : (
          <RiskMap
            // Grad-CAM maps are cell-level: the grid is drawn even in the district view.
            units={q.unitType === "cell" || layer === "influence" ? units : districts}
            outline={q.unitType === "cell" || layer === "influence" ? districts : undefined}
            scope={districts}
            results={results}
            bands={bands}
            visible={filtersOn && layer === "risk" ? visible : null}
            colorize={layer === "risk" ? undefined : colorize}
            selected={selection}
            focus={q.selectedUnitId}
            onSelect={selectUnit}
            onHover={hoverUnit}
            ariaLabel={`Mapa de riesgo por ${q.unitType === "cell" ? "celda" : "distrito"}, ${periodId ?? ""}`}
          />
        )}
        {risk.loading && <div className="map-loading">Cargando…</div>}
        {hoverUnitInfo && (
          <div className="map-tip" role="tooltip">
            <strong>{hoverUnitInfo.unit_type === "cell" ? `Celda ${hoverUnitInfo.unit_id}` : hoverUnitInfo.display_name}</strong>
            <span className="muted">{hoveredRef?.district_name
              ? `Distrito en el punto: ${hoveredRef.district_name}`
              : `${hoverUnitInfo.unit_type === "cell" ? "Distrito principal de la celda: " : ""}${hoverUnitInfo.district_name}`}</span>
            {hover?.lat != null && <span className="small">{hoveredRef?.street ? `Vía cercana al cursor: ${hoveredRef.street}` : `Coordenadas del cursor: ${hover.lat}, ${hover.lng}`}</span>}
            {!hovered ? <span>Sin resultado visible</span> : layer === "record" ? (
              <RecordTip r={hovered} />
            ) : layer === "influence" ? (
              influence.has(hovered.unit.unit_id) ? (
                <dl className="tip-kv">
                  <dt>Influencia</dt><dd><b>{fmtValue(influence.get(hovered.unit.unit_id)! * 100, 0)} %</b> de la máxima</dd>
                  <dt>Posición</dt><dd>{influenceRank.get(hovered.unit.unit_id)} de {influence.size} celdas</dd>
                </dl>
              ) : (
                <span>Fuera de las celdas de mayor influencia</span>
              )
            ) : hovered.risk_level ? (
              <RiskTip r={hovered} prev={prevIndex.get(hovered.unit.unit_id) ?? null} prevYear={q.active.year - 1} />
            ) : (
              <span>Sin resultado</span>
            )}
            <span className="muted small">{layer === "influence" ? "Explicación anual 2024" : periodLabel({ year: q.active.year, day_type: q.active.dayType, time_band: q.active.band })}</span>
          </div>
        )}
        <div className="legend-dock">
          {view !== "heat" && layer === "record" && (
            <section className="legend">
              <strong>Atropellos registrados por km²</strong>
              <p className="legend-sub">{q.active.year}, {DAY_LABEL[q.active.dayType].toLowerCase()}, {BANDS[q.active.band]}. Registro de las fuentes, no estimación.</p>
              <ul className="legend-classes">
                <li><span className="swatch" style={{ background: "#F4F3EF", border: "1px solid var(--line)" }} /> Sin eventos registrados</li>
                {DENSITY_RAMP.map((c, i) => (
                  <li key={c}><span className="swatch" style={{ background: c }} /> {i === 0 ? "≤" : ">"} {fmtValue(densityCuts[Math.max(0, i - 1)] ?? 0, 2)}</li>
                ))}
              </ul>
            </section>
          )}
          {view !== "heat" && layer === "influence" && (
            <section className="legend">
              <strong>Influencia en la estimación (Grad-CAM)</strong>
              <p className="legend-sub">
                {influenceStatus}
              </p>
              <Disclosure
                summary="Cómo leerlo"
                className="compact"
                items={[
                  ["Qué mide", "Cuánto elevó la estimación de la zona elegida lo que la red leyó en cada celda, en 2024 y años previos."],
                  ["Celdas oscuras", "Las que más pesaron. La más influyente vale 100 %."],
                  ["Cobertura", "Disponible para los 43 distritos y las 400 celdas de mayor riesgo de 2024."],
                  ["Límite", "Muestra en qué se apoyó el modelo, no las causas de los atropellos."],
                ]}
              />
              <ul className="legend-classes">
                <li><span className="swatch" style={{ background: "#F4F3EF", border: "1px solid var(--line)" }} /> Fuera de las 40 de mayor influencia</li>
                {INFLUENCE_RAMP.map((c, i) => (
                  <li key={c}><span className="swatch" style={{ background: c }} /> {i * 20} a {(i + 1) * 20} % de la máxima</li>
                ))}
              </ul>
            </section>
          )}
          {view === "heat" && (
            <section className="legend">
              <strong>Mapa de calor</strong>
              <p className="legend-sub">{layer === "risk" ? "Índice de riesgo estimado (0 a 100)" : layer === "record" ? "Atropellos registrados por km²" : "Influencia Grad-CAM"}</p>
              <div style={{ height: 12, borderRadius: 6, background: heatLegend(HEAT_GRADIENT[layer]) }} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}><span>Bajo</span><span>Alto</span></div>
              {layer === "record" && <p className="legend-sub">Escala relativa a la densidad máxima visible: {maxDensity > 0.0001 ? fmtValue(maxDensity, 2) : "0"} eventos/km². Cada mancha representa densidad interpolada entre celdas de 1 km. En cortes con pocos registros, aparecen manchas aisladas. Haz clic para consultar el conteo de la celda. La ausencia de color no demuestra ausencia de atropellos.</p>}
              {layer === "influence" && <p className="legend-sub">{influenceStatus} Se muestran hasta las 40 celdas de mayor influencia, respecto a la máxima.</p>}
              {layer === "risk" && <label className="heat-contour-toggle">
                <input type="checkbox" checked={heatContours} onChange={(e) => setHeatContours(e.target.checked)} />
                Contornos del índice (40 y 70)
              </label>}
              <p className="legend-sub">Superficie interpolada de la malla de 1 km. Consulte la celda para su valor exacto.</p>
            </section>
          )}
          {view !== "heat" && layer === "risk" && <Legend
            legend={legend}
            bands={bands}
            title={`Riesgo por ${q.unitType === "cell" ? "celda de 1 km" : "distrito"}`}
            subtitle={`${q.active.year}, ${DAY_LABEL[q.active.dayType].toLowerCase()}, ${BANDS[q.active.band]}. Escala común a todos los periodos.`}
          />}
        </div>
        <div className="map-scope">Provincia de Lima, 43 distritos (Callao excluido)</div>
      </main>

      <ZonePanel
        result={selected.data?.data.find((row) => row.period.period_id === periodId && row.unit.unit_id === q.selectedUnitId) ?? null}
        mapReference={coordinate ? pinnedRef?.street ?? `${coordinate.lat}, ${coordinate.lng}` : null}
        mapReferenceIsStreet={!!pinnedRef?.street}
        mapReferenceIsHeat={view === "heat"}
        pointDistrict={pinnedRef?.district_name ?? null}
        periodResults={risk.data?.data}
        bands={bands}
        onClose={() => { setPin(null); q.select(null); }}
        onCompareZones={() => {
          if (q.selectedUnitId) q.addCompareUnit(q.selectedUnitId);
          goCompare("spatial");
        }}
        onComparePeriods={() => {
          q.setTemporalUnit(q.selectedUnitId);
          goCompare("temporal");
        }}
        onOpenCorridors={goCorridors}
      />
    </div>
  );
}

function RiskTip({ r, prev, prevYear }: { r: RiskResult; prev: number | null; prevYear: number }) {
  const hist = r.historical_average;
  const vsHist = hist && r.indicator_value !== null ? ((r.indicator_value - hist) / hist) * 100 : null;
  const diff = prev !== null && r.risk_index !== null ? r.risk_index - prev : null;
  return (
    <dl className="tip-kv">
      <dt>Índice</dt>
      <dd><b>{fmtIndex(r.risk_index)}</b> {r.risk_level ? LEVEL_LABEL[r.risk_level].toLowerCase() : ""}</dd>
      <dt>Esperado</dt>
      <dd>{fmtValue(r.indicator_value, 3)} atropellos por km² al año</dd>
      {diff !== null && (
        <>
          <dt>Frente a {prevYear}</dt>
          <dd className={Math.abs(diff) < 2 ? "" : diff > 0 ? "delta-up" : "delta-down"}>
            {Math.abs(diff) < 2 ? "estable" : `${diff > 0 ? "▲ sube" : "▼ baja"} ${fmtValue(Math.abs(diff), 0)} puntos`}
          </dd>
        </>
      )}
      {vsHist !== null && (
        <>
          <dt>Frente al histórico</dt>
          <dd className={vsHist > 0 ? "delta-up" : "delta-down"}>{vsHist > 0 ? "+" : "−"}{fmtValue(Math.abs(vsHist), 0)} %</dd>
        </>
      )}
    </dl>
  );
}

function RecordTip({ r }: { r: RiskResult }) {
  if (r.observed.events === null) return <span>Sin registro disponible para este periodo</span>;
  const sev = r.breakdown?.severity;
  return (
    <dl className="tip-kv">
      <dt>Registrados</dt>
      <dd><b>{fmtCount(r.observed.events)}</b>, {fmtValue(r.observed.events / Math.max(r.unit.area_km2, 0.1), 2)} por km²</dd>
      {sev && r.observed.events > 0 && (
        <>
          <dt>Con fallecido</dt><dd>{fmtCount(sev.fatal)}</dd>
          <dt>Con lesionados</dt><dd>{fmtCount(sev.nonfatal)}</dd>
        </>
      )}
      <dt>Peatones</dt>
      <dd>{fmtCount(r.observed.pedestrians_deceased)} {r.observed.pedestrians_deceased === 1 ? "fallecido" : "fallecidos"}, {fmtCount(r.observed.pedestrians_injured)} {r.observed.pedestrians_injured === 1 ? "lesionado" : "lesionados"}</dd>
    </dl>
  );
}


function useMapReference(point: { lat: number; lng: number } | null, period: string | null, delay: number) {
  const [resolved, setResolved] = useState<{ key: string; value: MapReference } | null>(null);
  const lat = point?.lat;
  const lng = point?.lng;
  const key = `${period}|${lat},${lng}`;
  useEffect(() => {
    if (lat === undefined || lng === undefined) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      api.mapReference(lat, lng, request.signal).then((value) => {
        if (!request.signal.aborted) setResolved({ key, value });
      }).catch(() => { /* Coordinates remain available if the reference lookup fails. */ });
    }, delay);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [key, delay, lat, lng]);
  return resolved?.key === key ? resolved.value : null;
}
