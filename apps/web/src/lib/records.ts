import type { Counts, Period } from "../api/types";
import { SOURCE_LABEL } from "./format";

export const TYPE_LABEL: Record<string, string> = {
  atropello: "Atropello",
  atropello_fuga: "Atropello y fuga",
  choque_y_atropello: "Choque y atropello",
  otro: "Otro con peatón",
  sin_clasificar: "Sin clasificar",
};

export const SEVERITY_LABEL: Record<string, string> = {
  fatal: "Con fallecido", nonfatal: "Con lesionados", material_only: "Solo daños", unknown: "Sin dato",
};

export const rankedCounts = (counts: Counts) => Object.entries(counts)
  .filter(([, value]) => value > 0)
  .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));

export const CENACOM = "mininter_cenacom";
export const ONSV = "onsv_georeferenced_crashes";

export const FAMILY_LABEL: Record<string, string> = { cenacom: "CENACOM", onsv: "ONSV" };
export const FAMILY_SCOPE: Record<string, string> = {
  cenacom: "todas las severidades",
  onsv: "siniestros con peatones y al menos una víctima fatal",
};

export const HISTORY = "CENACOM 2011–2017 (2017 hasta junio) y ONSV 2021–2024";

export function sourceDescription(period: Period): string {
  return period.observing_sources.filter(Boolean).map((source) => {
    if (source === CENACOM) {
      const coverage = period.year === 2017 ? ", enero–junio" : "";
      const location = period.year <= 2014 ? ", distrito de la comisaría" : "";
      return `CENACOM · ${FAMILY_SCOPE.cenacom}${coverage}${location}`;
    }
    if (source === ONSV) return `ONSV · ${FAMILY_SCOPE.onsv}`;
    return SOURCE_LABEL[source] ?? source;
  }).join(" / ") || "Sin fuente de eventos";
}

export function observedPeriodsComparable(a: Period, b: Period): boolean {
  const sources = a.observing_sources.filter(Boolean).sort();
  if (!sources.length || sources.join() !== b.observing_sources.filter(Boolean).sort().join()) return false;
  if (a.day_type !== b.day_type || a.time_band !== b.time_band) return false;
  if (a.year === b.year) return true;
  if (sources.length !== 1) return false;
  if (sources[0] === ONSV) return true;
  return sources[0] === CENACOM && a.year !== 2017 && b.year !== 2017
    && (a.year <= 2014) === (b.year <= 2014);
}
