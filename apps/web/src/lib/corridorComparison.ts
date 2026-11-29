import type { CorridorProps, Counts, Coverage } from "../api/types";
import { CENACOM, ONSV } from "./records";

export interface CorridorCut {
  year: number;
  dayType?: string;
  band?: number;
}

export interface CorridorMeasure {
  count: number | null;
  counts: Counts | null;
  windows: [string, [string, string]][];
  status: "available" | "no_source" | "no_locations" | "no_detail";
}

export function corridorMeasure(
  corridor: CorridorProps, cut: CorridorCut, coverage: Coverage,
  locatedYears: string[] | null, sources: string[],
): CorridorMeasure {
  const { year, dayType, band } = cut;
  const windows = Object.entries(coverage).flatMap(([family, years]): CorridorMeasure["windows"] =>
    years[year] ? [[family, years[year]]] : [],
  );
  const empty = { count: null, counts: null, windows };
  if (!windows.length && !sources.length) return { ...empty, status: "no_source" };
  if (locatedYears && !locatedYears.includes(String(year))) return { ...empty, status: "no_locations" };
  if (dayType && !corridor.by_cut) return { ...empty, status: "no_detail" };
  if (!corridor.by_cut) {
    return { ...empty, count: corridor.by_year[year] ?? null, status: "available" };
  }
  const prefix = dayType ? `${year}|${dayType}|${band}` : `${year}|`;
  const counts: Counts = {};
  for (const [key, byFamily] of Object.entries(corridor.by_cut)) {
    if (!key.startsWith(prefix)) continue;
    for (const byType of Object.values(byFamily)) {
      for (const [type, value] of Object.entries(byType)) counts[type] = (counts[type] ?? 0) + value;
    }
  }
  const count = Object.values(counts).reduce((sum, value) => sum + value, 0);
  return { ...empty, count: count || (locatedYears && windows.length ? 0 : null), counts, status: "available" };
}

export function compatibleCorridorYears(a: number, b: number, sourcesA: string[], sourcesB: string[], windowsA: CorridorMeasure["windows"], windowsB: CorridorMeasure["windows"]): boolean {
  if (a === b) return true;
  if (sourcesA.length !== 1 || sourcesA.join() !== sourcesB.join()) return false;
  if (windowsA.length || windowsB.length) {
    const full = (windows: CorridorMeasure["windows"]) => windows.length === 1
      && windows[0][1][0].endsWith("-01-01") && windows[0][1][1].endsWith("-12-31");
    if (!full(windowsA) || !full(windowsB) || windowsA[0][0] !== windowsB[0][0]) return false;
  }
  return sourcesA[0] === ONSV || (sourcesA[0] === CENACOM && a >= 2015 && a <= 2016 && b >= 2015 && b <= 2016);
}
