// Map and legend container (Figure 5C, RF-01, HU-01..HU-05).
// Leaflet is driven directly (not through react-leaflet) so that restyling
// ~2,900 polygons on a period change does not rebuild the layer.

import L from "leaflet";
import { useEffect, useId, useRef } from "react";

import type { RiskResult, UnitCollection } from "../api/types";
import { addScopeMask, createBaseMap, LIMA_BOUNDS } from "../lib/basemap";
import { colorFor, type ClassBand } from "../lib/levels";

const synchronized = new WeakSet<L.Map>();
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};

function focusNeighbor(map: L.Map, group: L.GeoJSON, from: L.Polygon, [dx, dy]: [number, number]) {
  const origin = map.project(from.getBounds().getCenter());
  let best = Infinity;
  let nearest = from;
  group.eachLayer((layer) => {
    const polygon = layer as L.Polygon;
    const p = map.project(polygon.getBounds().getCenter()).subtract(origin);
    const forward = p.x * dx + p.y * dy;
    const sideways = Math.abs(p.x * dy - p.y * dx);
    const score = forward + 2 * sideways;
    if (forward > 1 && sideways <= forward && score < best) {
      best = score;
      nearest = polygon;
    }
  });
  if (nearest !== from) {
    const center = nearest.getBounds().getCenter();
    if (!map.getBounds().pad(-0.1).contains(center)) map.panTo(center, { animate: false });
    (nearest.getElement() as SVGElement | undefined)?.focus({ preventScroll: true });
  }
}

export interface RiskMapProps {
  units: UnitCollection;
  outline?: UnitCollection; // district borders drawn over cells
  scope?: UnitCollection; // the 43 districts: everything outside is dimmed
  results: Map<string, RiskResult>;
  bands: ClassBand[];
  visible?: Set<string> | null; // units passing the filters (null = all)
  selected?: string[];
  labels?: Map<string, string>; // badge per unit (comparisons: A, B, C...)
  focus?: string | null; // unit to zoom to
  colorize?: (unitId: string) => string | null; // overrides the risk ramp (analysis maps)
  onSelect?: (unitId: string, latlng?: L.LatLng) => void;
  sync?: Set<L.Map>;
  reference?: string;
  onHover?: (unitId: string | null, latlng: L.LatLng | null) => void;
  ariaLabel: string;
}

/** Inject the diagonal hatch used for "no result" units into the SVG renderer. */
function ensureHatch(renderer: L.SVG, id: string) {
  const svg = (renderer as unknown as { _container: SVGSVGElement })._container;
  if (!svg || svg.querySelector(`#${id}`)) return;
  const ns = "http://www.w3.org/2000/svg";
  const defs = document.createElementNS(ns, "defs");
  defs.innerHTML = `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" fill="#F4F4F1"/><line x1="0" y1="0" x2="0" y2="6" stroke="#A9A9A4" stroke-width="1.4"/></pattern>`;
  svg.insertBefore(defs, svg.firstChild);
}

export function RiskMap(props: RiskMapProps) {
  const hatch = `no-result-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.GeoJSON | null>(null);
  const outlineLayer = useRef<L.GeoJSON | null>(null);
  const labelLayer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef(props);
  handlers.current = props;

  // Create the map once.
  useEffect(() => {
    if (!host.current) return;
    const renderer = L.svg({ padding: 0.3 });
    const m = createBaseMap(host.current, renderer);
    m.on("layeradd", () => ensureHatch(renderer, hatch));
    map.current = m;
    labelLayer.current = L.layerGroup().addTo(m);
    const peers = props.sync;
    const peer = peers?.values().next().value;
    if (peer) m.setView(peer.getCenter(), peer.getZoom(), { animate: false });
    peers?.add(m);
    if (peers) m.on("moveend", () => {
      if (synchronized.has(m)) return;
      for (const target of peers) {
        if (target !== m && (target.getZoom() !== m.getZoom() || !target.getCenter().equals(m.getCenter()))) {
          synchronized.add(target);
          try {
            target.setView(m.getCenter(), m.getZoom(), { animate: false });
          } finally {
            synchronized.delete(target);
          }
        }
      }
    });
    return () => {
      peers?.delete(m);
      m.remove();
      map.current = null;
    };
  }, [props.sync, hatch]);

  // (Re)build the unit layer when the geometry set changes (cell <-> district).
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    layer.current?.remove();
    let tabStop: SVGElement | null = null;
    layer.current = L.geoJSON(props.units as GeoJSON.FeatureCollection, {
      style: () => ({ weight: 0.5, color: "#FFFFFF", fillOpacity: 0.9 }),
      onEachFeature: (feature, lyr) => {
        const id = (feature.properties as { unit_id: string }).unit_id;
        lyr.on("click", (e: L.LeafletMouseEvent) => handlers.current.onSelect?.(id, e.latlng));
        lyr.on("mousemove", (e: L.LeafletMouseEvent) => handlers.current.onHover?.(id, e.latlng));
        if (handlers.current.onHover && handlers.current.onSelect) {
          lyr.on("add", () => {
            const poly = lyr as L.Polygon;
            const el = poly.getElement() as SVGElement | undefined;
            if (!el) return;
            const { district_name, display_name, unit_type } = feature.properties;
            el.tabIndex = tabStop === null ? 0 : -1;
            tabStop ??= el;
            el.setAttribute("role", "button");
            el.setAttribute("aria-keyshortcuts", "ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space");
            el.setAttribute("aria-label", unit_type === "cell" ? `Celda ${id}, ${district_name}` : display_name);
            el.addEventListener("focus", () => {
              if (tabStop) tabStop.tabIndex = -1;
              el.tabIndex = 0;
              tabStop = el;
              handlers.current.onHover?.(id, null);
            });
            el.addEventListener("blur", () => handlers.current.onHover?.(null, null));
            el.addEventListener("keydown", (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handlers.current.onSelect?.(id);
                return;
              }
              const direction = ARROWS[e.key];
              if (direction && layer.current) {
                e.preventDefault();
                e.stopPropagation();
                focusNeighbor(m, layer.current, poly, direction);
              }
            });
          });
        }
        lyr.on("mouseout", () => handlers.current.onHover?.(null, null));
      },
    }).addTo(m);
    outlineLayer.current?.bringToFront();
  }, [props.units]);

  // Dim everything outside the province of Lima (43 districts) so the scope is unambiguous.
  useEffect(() => {
    const m = map.current;
    if (!m || !props.scope) return;
    const mask = addScopeMask(m, props.scope);
    return () => {
      mask.remove();
    };
  }, [props.scope]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    outlineLayer.current?.remove();
    outlineLayer.current = props.outline
      ? L.geoJSON(props.outline as GeoJSON.FeatureCollection, {
          interactive: false,
          style: { weight: 0.8, color: "#41444A", fill: false, opacity: 0.7 },
        }).addTo(m)
      : null;
  }, [props.outline]);

  // Restyle on every result / filter / selection change.
  useEffect(() => {
    const selected = new Set(props.selected ?? []);
    layer.current?.eachLayer((lyr) => {
      const path = lyr as L.Path & { feature: { properties: { unit_id: string } } };
      const id = path.feature.properties.unit_id;
      const result = props.results.get(id);
      const color = props.colorize ? props.colorize(id) : colorFor(result?.risk_index ?? null, props.bands);
      const inFilter = !props.visible || props.visible.has(id);
      const isSelected = selected.has(id);
      path.setStyle({
        fillColor: color ?? `url(#${hatch})`,
        fillOpacity: inFilter ? (color ? 0.82 : 0.9) : 0.1,
        color: id === props.reference ? "#0b615e" : isSelected ? "#16181D" : "#FFFFFF",
        weight: id === props.reference ? 4 : isSelected ? 2.4 : 0.4,
        opacity: inFilter || isSelected ? 1 : 0.3,
      });
      if (isSelected) path.bringToFront();
    });
    outlineLayer.current?.bringToFront();
  }, [props.results, props.bands, props.visible, props.selected, props.colorize, props.units, props.reference, hatch]);

  // Badges for compared units.
  useEffect(() => {
    const group = labelLayer.current;
    if (!group || !layer.current) return;
    group.clearLayers();
    if (!props.labels) return;
    layer.current.eachLayer((lyr) => {
      const poly = lyr as L.Polygon & { feature: { properties: { unit_id: string } } };
      const label = props.labels!.get(poly.feature.properties.unit_id);
      if (!label) return;
      L.marker(poly.getBounds().getCenter(), {
        interactive: false,
        icon: L.divIcon({
          className: `map-badge map-badge-${label.toLowerCase()}`, html: label, iconSize: [20, 20],
        }),
      }).addTo(group);
    });
  }, [props.labels, props.units]);

  useEffect(() => {
    if (!props.focus || !layer.current || !map.current) return;
    layer.current.eachLayer((lyr) => {
      const poly = lyr as L.Polygon & { feature: { properties: { unit_id: string } } };
      if (poly.feature.properties.unit_id === props.focus) {
        map.current!.fitBounds(poly.getBounds(), { maxZoom: 13, padding: [40, 40], animate: false });
      }
    });
  }, [props.focus, props.units]);

  return <div ref={host} className="map" role="application" aria-label={props.ariaLabel} />;
}

export function resetView(m: L.Map) {
  m.fitBounds(LIMA_BOUNDS);
}
