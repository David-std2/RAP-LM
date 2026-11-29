// Street corridors (D-09): the street-level view that Vision Zero programmes
// call a high-injury network. It ranks named streets of each district by
// recorded pedestrian collisions per km and shows how concentrated the record
// is. Recorded history, not a prediction (same caveat as those networks).

import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";

import { api } from "../api/client";
import type { CorridorCollection, CorridorProps, Meta, UnitCollection } from "../api/types";
import { useApi } from "../api/useApi";
import { HISTORY } from "../lib/records";
import { SubtypeBars } from "../components/RecordBreakdown";
import { LineChart, type LineSeries } from "../components/charts";
import { FACTOR_LABEL } from "../components/ZonePanel";
import { Disclosure, InfoTip, Notice } from "../components/Controls";
import { addScopeMask, createBaseMap } from "../lib/basemap";
import { exportCsv, type ExportColumn } from "../lib/export";
import { BANDS, fmtCount, fmtValue } from "../lib/format";
import { colorFor, type ClassBand } from "../lib/levels";

const PRIOR_KM = 0.5;
const DENSITY_RAMP = ["#F8CBB8", "#F09A80", "#E0664D", "#BF3A2E", "#7E1F22"];
const VEHICLE_NAME: Record<string, string> = {
  auto: "auto",
  camioneta: "camioneta",
  combi_minibus: "combi o minibús",
  bus: "bus",
  carga: "carga",
  moto: "moto",
  mototaxi: "mototaxi",
  bicicleta: "bicicleta o triciclo",
  no_identificado: "no identificado",
};
const SUBPERIOD_LABEL = ["Lab 0-6", "Lab 6-12", "Lab 12-18", "Lab 18-24", "FdS 0-6", "FdS 6-12", "FdS 12-18", "FdS 18-24"];

interface Props {
  districts: UnitCollection;
  meta: Meta;
  bands: ClassBand[];
  district: string;
  onDistrict: (id: string) => void;
  onCompare: (corridor: CorridorProps) => void;
}

export function CorridorsPage({ districts, meta, bands, district, onDistrict, onCompare }: Props) {
  const [limit, setLimit] = useState(300);
  const [minKm, setMinKm] = useState(0.3);
  const [selected, setSelected] = useState<string | null>(null);
  const data = useApi(
    (s) => api.corridors({
      districtIds: district ? [district] : undefined, limit, minEvents: 0,
      minLengthKm: minKm, ranking: "adjusted",
    }, s),
    [district, limit, minKm],
  );
  const all = useApi((s) => api.model(s), []);
  const enriched = !data.loading ? data.data : null;
  const features = enriched?.features ?? [];
  const current = features.find((f) => f.id === selected)?.properties ?? null;
  const summary = all.data?.corridor_summary;
  const options = useMemo(
    () => districts.features.map((f) => ({ id: f.properties.unit_id, name: f.properties.display_name })).sort((a, b) => a.name.localeCompare(b.name, "es")),
    [districts],
  );
  const columns: ExportColumn<CorridorProps>[] = [
    { header: "corridor_id", value: (r) => r.corridor_id },
    { header: "district", value: (r) => r.district_name },
    { header: "street", value: (r) => r.street },
    { header: "length_km", value: (r) => r.length_km },
    { header: "events", value: (r) => r.events },
    { header: "events_per_km", value: (r) => r.events_per_km },
    { header: "adjusted_events_per_km", value: (r) => r.rate_adj ?? null },
    { header: "injured", value: (r) => r.injured },
    { header: "deceased", value: (r) => r.deceased },
    { header: "mean_risk_index", value: (r) => r.mean_risk_index },
  ];

  return (
    <div className="workspace">
      <aside className="rail" aria-label="Filtros de vías críticas">
        <div>
          <h2 className="rail-title">Vías críticas</h2>
          <p className="rail-lead">
            Tasa histórica ajustada por km. {HISTORY}.
          </p>
          {summary && (
            <p className="rail-lead">
              En Lima, el 10 % de la longitud de calles con mayor densidad concentra el{" "}
              <strong>{Math.round((summary.concentration["10%_length"] ?? 0) * 100)} %</strong> de los atropellos ubicados.
            </p>
          )}
        </div>
        <div className="rail-section">
          <label className="field-label" htmlFor="corr-district">Distrito</label>
          <select id="corr-district" className="select" value={district} onChange={(e) => { onDistrict(e.target.value); setSelected(null); }}>
            <option value="">Los 43 distritos (los más críticos)</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
          <label className="field-label" htmlFor="corr-limit">Tramos de calle mostrados: {limit}</label>
          <input id="corr-limit" type="range" min={50} max={1000} step={50} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
          <label className="field-label" htmlFor="corr-min">Longitud mínima del tramo</label>
          <select id="corr-min" className="select" value={minKm} onChange={(e) => setMinKm(Number(e.target.value))}>
            <option value={0}>Todos</option>
            <option value={0.3}>0,3 km</option>
            <option value={0.5}>0,5 km</option>
            <option value={1}>1 km</option>
          </select>
          <button type="button" className="btn" disabled={!features.length} onClick={() => exportCsv(`rap-lm-vias-criticas${district ? `-${district}` : ""}`, features.map((f) => f.properties), columns, meta, `${HISTORY} | distrito ${district || "todos"} | mínimo ${minKm} km | máximo ${limit} tramos`)}>
            Exportar CSV
          </button>
        </div>
        <Disclosure
          summary="Cómo se calcula la tasa"
          defaultOpen
          items={[
            ["Tasa ajustada", <>Se suman {fmtValue(PRIOR_KM, 1)} km con la tasa media de Lima a cada calle, para que un tramo corto con pocos atropellos no quede con una tasa desproporcionada.</>],
            ["Cruces", "Un atropello en un cruce reparte medio evento a cada calle."],
            ["Doble calzada", "Las avenidas con dos calzadas suman ambas vías en la longitud."],
            ["Fuera del ranking", <>{summary ? fmtCount(summary.events_not_on_corridor) : "…"} atropellos sin calle identificable.</>],
          ]}
        />
      </aside>

      <main className="map-area">
        {data.error && <Notice tone="error">{data.error.message}</Notice>}
        <CorridorMap data={enriched} scope={districts} selected={selected} onSelect={setSelected} />
        {data.loading && <div className="map-loading">Cargando…</div>}
        <div className="legend-dock">
          <section className="legend">
            <strong>Atropellos por km</strong>
            <p className="legend-sub">Grosor y color según densidad de eventos registrados</p>
            <ul className="legend-classes">
              {["< p20", "p20-p40", "p40-p60", "p60-p80", "> p80"].map((l, i) => (
                <li key={l}>
                  <span className="swatch" style={{ background: DENSITY_RAMP[i], height: 4 + i, width: 18 }} /> {l}
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="map-scope">Provincia de Lima, 43 distritos</div>
      </main>

      <aside className={`zone-panel corridor-panel${selected ? " has-selection" : ""}`} aria-label="Detalle de vías críticas">
          <section className="card corridor-ranking">
            <header>
              <h3>Calles con mayor tasa <InfoTip text="Atropellos registrados por kilómetro de calle, con una tasa ajustada para que los tramos muy cortos no dominen el ranking." align="right" /></h3>
              <span className="card-sub">{features.length} tramos (máximo {limit})</span>
            </header>
            {!data.loading && !data.error && features.length === 0 && <Notice>No hay tramos para estos filtros.</Notice>}
            <div className="corridor-ranking-scroll" tabIndex={0} aria-label="Ranking de vías">
            <table className="panel-table">
              <thead>
                <tr>
                  <th scope="col" className="num">#</th>
                  <th scope="col">Calle</th>
                  <th scope="col" className="num" title="Atropellos asignados al tramo">Asign.</th>
                  <th scope="col" className="num">km</th>
                  <th scope="col" className="num" title="Atropellos por km, tasa ajustada">Por km (ajustado)</th>
                </tr>
              </thead>
              <tbody>
                {features.map((f, i) => (
                  <tr key={f.id} className={f.id === selected ? "corridor-selected" : ""} onClick={() => setSelected(f.id)}>
                    <td className="num muted">{i + 1}</td>
                    <td>
                      <button type="button" className="link-btn" aria-pressed={f.id === selected} onClick={(e) => { e.stopPropagation(); setSelected(f.id); }}>
                        {f.properties.street}
                      </button>
                      <span className="sub">{f.properties.district_name}</span>
                    </td>
                    <td className="num">{fmtCount(f.properties.events)}</td>
                    <td className="num">{fmtValue(f.properties.length_km, 1)}</td>
                    <td className="num strong">{fmtValue(f.properties.rate_adj ?? f.properties.events_per_km, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <p className="card-note">{HISTORY}. Eventos asignados a vías de OpenStreetMap. ONSV cubre siniestros con al menos una víctima fatal.</p>
          </section>
        {current && <CorridorDetail c={current} bands={bands} onBack={() => setSelected(null)} onCompare={() => onCompare(current)} />}
        {summary && !current && (
          <section className="card">
            <header>
              <h3>Curva de concentración <InfoTip text="Recorre las calles de mayor a menor densidad y acumula sus atropellos. Cuanto más se aleja de la diagonal, más concentrado está el problema." align="right" /></h3>
            </header>
            <p className="muted small">Qué parte de los atropellos ubicados se acumula al recorrer las calles de mayor a menor densidad.</p>
            <LineChart
              height={140}
              series={[
                {
                  name: "Atropellos acumulados",
                  color: "#bf3a2e",
                  points: [[0, 0], [5, Math.round(summary.concentration["5%_length"] * 100)], [10, Math.round(summary.concentration["10%_length"] * 100)], [20, Math.round(summary.concentration["20%_length"] * 100)], [100, 100]],
                },
                { name: "Distribución uniforme", color: "#b9b6ae", dashed: true, points: [[0, 0], [100, 100]] },
              ]}
              xLabel="% de la longitud de calles"
              xFormat={(v) => `${v.toFixed(0)} %`}
              yFormat={(v) => `${v.toFixed(0)} %`}
            />
          </section>
        )}
      </aside>
    </div>
  );
}

function CorridorDetail({ c, bands, onBack, onCompare }: { c: CorridorProps; bands: ClassBand[]; onBack: () => void; onCompare: () => void }) {
  const years = Object.keys(c.by_year).sort();
  const history: LineSeries[] = [
    { name: "CENACOM", color: "var(--chart-2)", points: years.filter((y) => +y <= 2017).map((y) => [Number(y), c.by_year[y]]) },
    { name: "ONSV", color: "var(--chart-1)", points: years.filter((y) => +y >= 2021).map((y) => [Number(y), c.by_year[y]]) },
  ];
  const peak = c.by_subperiod.indexOf(Math.max(...c.by_subperiod));
  const riskColor = colorFor(c.mean_risk_index, bands);
  return (
    <>
      <section className="card">
        <div className="zone-head">
          <div>
            <h2>{c.street}</h2>
            <p className="muted">{c.district_name}, {fmtValue(c.length_km, 1)} km de vía mapeada</p>
          </div>
          <button type="button" className="icon-btn" onClick={onBack} aria-label="Cerrar detalle de vía"><span className="close-icon" aria-hidden="true" /></button>
        </div>
        <div className="kpi-row" style={{ marginTop: 12 }}>
          <div className="kpi"><span className="kpi-label">Atropellos</span><span className="kpi-value">{fmtCount(c.events)}</span><span className="kpi-foot">asignados al tramo</span></div>
          <div className="kpi"><span className="kpi-label">Por km, ajustado</span><span className="kpi-value">{fmtValue(c.rate_adj ?? c.events_per_km, 1)}</span><span className="kpi-foot">sin ajustar {fmtValue(c.events_per_km, 1)} en {fmtValue(c.length_km, 2)} km</span></div>
          <div className="kpi">
            <span className="kpi-label">Riesgo modelado</span>
            <span className="kpi-value">{c.mean_risk_index === null ? "–" : Math.round(c.mean_risk_index)}</span>
            <span className="kpi-foot"><span className="swatch" style={{ background: riskColor ?? undefined }} /> índice medio de sus celdas</span>
          </div>
        </div>
        <div className="zone-actions"><button className="btn" type="button" onClick={onCompare}>Comparar esta vía</button></div>
      </section>
      <section className="card">
        <Disclosure summary="Subtipos asignados a la vía" defaultOpen>
        <p className="card-note">{HISTORY}. Porcentaje sobre {fmtCount(c.events)} eventos asignados.</p>
        {c.by_type ? <SubtypeBars counts={c.by_type} total={c.events} /> : <p className="muted small">Sin desglose en el artefacto publicado.</p>}
        </Disclosure>
      </section>
      <section className="card">
        <header><h3>Atropellos asignados por año</h3></header>
        <LineChart
          height={130}
          series={history.filter((series) => series.points.length > 0)}
          xFormat={(v) => String(Math.round(v))}
          yFormat={(v) => v.toFixed(0)}
        />
        <p className="card-note">2018-2020 sin fuente. Desde 2021 solo se registran siniestros con fallecido (ONSV).</p>
      </section>
      <section className="card">
        <header><h3>Cuándo ocurren</h3><span className="card-sub">pico: {SUBPERIOD_LABEL[peak]}</span></header>
        {c.by_subperiod.map((v, i) => (
          <div key={i} className="bar-row" style={{ gridTemplateColumns: "80px 1fr 36px" }}>
            <span className="small">{SUBPERIOD_LABEL[i]}</span>
            <span className="bar-track"><span className="bar-fill" style={{ left: 0, width: `${(v / Math.max(...c.by_subperiod, 1)) * 100}%`, background: "var(--chart-2)" }} /></span>
            <span className="num small">{fmtCount(v)}</span>
          </div>
        ))}
        <p className="card-note">Lab: laborable; FdS: fin de semana. Franjas de {BANDS.join(", ")}.</p>
      </section>
      <section className="card">
        <dl className="kv compact corridor-facts">
          <dt>Lesionados</dt><dd>{fmtCount(c.injured)}</dd>
          <dt>Fallecidos</dt><dd>{fmtCount(c.deceased)}</dd>
          <dt>Fuentes</dt><dd>{Object.entries(c.by_family).map(([k, v]) => `${k === "cenacom" ? "CENACOM" : "ONSV"} ${fmtCount(v)}`).join(", ")}</dd>
          <dt>Ubicación</dt><dd>{Object.entries(c.located_via).map(([k, v]) => `${k === "street" ? "tramo" : k === "intersection" ? "cruce" : "punto asociado por proximidad"} (${fmtCount(v)})`).join(", ")}</dd>
          {c.by_vehicle && (
            <>
              <dt>Vehículos</dt>
              <dd>
                {Object.entries(c.by_vehicle)
                  .filter(([, v]) => v > 0)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => `${VEHICLE_NAME[k] ?? k} (${fmtCount(v)})`)
                  .join(", ")}
              </dd>
            </>
          )}
          {c.by_factor && (
            <>
              <dt>Factores</dt>
              <dd>
                {Object.entries(c.by_factor)
                  .filter(([k, v]) => v > 0 && k !== "sin_causa")
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5)
                  .map(([k, v]) => `${(FACTOR_LABEL as Record<string, string>)[k]?.toLowerCase() ?? k} ${fmtCount(v)}`)
                  .join(", ") || "sin causa registrada"}
              </dd>
            </>
          )}
        </dl>
      </section>
    </>
  );
}

export function CorridorMap({ data, scope, selected, onSelect, colors, ariaLabel }: {
  data: CorridorCollection | null; scope: UnitCollection; selected?: string | null;
  onSelect?: (id: string) => void; colors?: ReadonlyMap<string, string>; ariaLabel?: string;
}) {
  const isComparison = colors !== undefined;
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.GeoJSON | null>(null);
  const previousData = useRef<CorridorCollection | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    if (!host.current) return;
    const m = createBaseMap(host.current, L.svg({ padding: 0.3 }), { showLabels: !isComparison });
    const mask = addScopeMask(m, scope);
    map.current = m;
    return () => {
      layer.current?.remove();
      layer.current = null;
      previousData.current = null;
      mask.remove();
      m.remove();
      map.current = null;
    };
  }, [scope, isComparison]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    layer.current?.remove();
    const changedData = previousData.current !== data;
    previousData.current = data;
    if (!data) return;
    const dens = data.features.map((f) => f.properties.rate_adj ?? f.properties.events_per_km).sort((a, b) => a - b);
    const q = (p: number) => dens[Math.min(dens.length - 1, Math.floor(p * dens.length))] ?? 0;
    const cuts = [q(0.2), q(0.4), q(0.6), q(0.8)];
    layer.current = L.geoJSON(data as unknown as GeoJSON.FeatureCollection, {
      style: (f) => {
        const p = f!.properties as CorridorProps;
        const k = cuts.filter((c) => (p.rate_adj ?? p.events_per_km) > c).length;
        const isSel = f!.id === selected || p.corridor_id === selected;
        return { color: colors?.get(p.corridor_id) ?? (isSel ? "#16181d" : DENSITY_RAMP[k]), weight: isSel || colors?.has(p.corridor_id) ? 6 : isComparison ? 3 : 2 + k, opacity: isComparison && !colors?.has(p.corridor_id) ? 0.7 : 0.95 };
      },
      onEachFeature: (f, lyr) => {
        const p = f.properties as CorridorProps;
        const label = document.createElement("span");
        label.textContent = `${p.street}, ${p.district_name}`;
        lyr.bindTooltip(label, { sticky: true });
        lyr.on("click", () => select.current?.(p.corridor_id));
      },
    }).addTo(m);
    if (selected) {
      layer.current.eachLayer((l) => {
        const pl = l as L.Polyline & { feature: { properties: CorridorProps } };
        if (pl.feature.properties.corridor_id === selected) {
          pl.bringToFront();
          m.fitBounds(pl.getBounds(), { maxZoom: 15, padding: [60, 60] });
        }
      });
    }
    if (!selected && changedData && layer.current.getBounds().isValid()) {
      m.fitBounds(layer.current.getBounds(), { maxZoom: 14, padding: [40, 40] });
    }
  }, [data, selected, colors]);

  return <div ref={host} className="map" role="application" aria-label={ariaLabel ?? (isComparison ? "Mapa de vías comparadas" : "Mapa de vías críticas")} />;
}
