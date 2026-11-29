import { describe, expect, it } from "vitest";
import type { CorridorProps, Period } from "../api/types";
import { compatibleCorridorYears, corridorMeasure } from "../lib/corridorComparison";
import { CENACOM, ONSV, observedPeriodsComparable } from "../lib/records";

const period = (year: number, source: string, time_band = 3) =>
  ({ year, day_type: "weekday", time_band, observing_sources: [source] }) as Period;

describe("historical comparisons", () => {
  it("requires the same source, location basis, coverage and time slot for observed deltas", () => {
    expect(observedPeriodsComparable(period(2011, CENACOM), period(2024, ONSV))).toBe(false);
    expect(observedPeriodsComparable(period(2014, CENACOM), period(2015, CENACOM))).toBe(false);
    expect(observedPeriodsComparable(period(2016, CENACOM), period(2017, CENACOM))).toBe(false);
    expect(observedPeriodsComparable(period(2021, ONSV), period(2024, ONSV, 2))).toBe(false);
    expect(observedPeriodsComparable(period(2021, ONSV), period(2024, ONSV))).toBe(true);
  });

  const coverage = { onsv: { 2023: ["2023-01-01", "2023-12-31"], 2024: ["2024-01-01", "2024-12-31"] } } as const;
  const windows = {
    onsv: { 2023: [...coverage.onsv[2023]] as [string, string], 2024: [...coverage.onsv[2024]] as [string, string] },
  };
  const road = {
    by_year: { 2024: 3.5 },
    by_subperiod: [0, 0, 0, 3.5],
    by_cut: {
      "2024|weekday|3": { onsv: { atropello: 1, sin_clasificar: 0.5 } },
      "2024|weekend|0": { onsv: { atropello: 2 } },
    },
  } as unknown as CorridorProps;

  it("aggregates intersections and subtypes from the selected joint cut", () => {
    const result = corridorMeasure(road, { year: 2024, dayType: "weekday", band: 3 }, windows, ["2024"], [ONSV]);
    expect(result.count).toBe(1.5);
    expect(result.counts).toEqual({ atropello: 1, sin_clasificar: 0.5 });
    expect(corridorMeasure(road, { year: 2024 }, windows, ["2024"], [ONSV]).count).toBe(3.5);
    expect(corridorMeasure(road, { year: 2024, dayType: "weekday", band: 0 }, windows, ["2024"], [ONSV]).count).toBe(0);
  });

  it("preserves missing coverage, missing street precision and annual-only legacy data", () => {
    expect(corridorMeasure(road, { year: 2019 }, windows, ["2024"], []).status).toBe("no_source");
    expect(corridorMeasure(road, { year: 2023 }, windows, ["2024"], [ONSV]).status).toBe("no_locations");
    const legacy = { ...road, by_cut: null };
    expect(corridorMeasure(legacy, { year: 2024 }, {}, null, [ONSV]).count).toBe(3.5);
    expect(corridorMeasure(legacy, { year: 2023 }, {}, null, [ONSV]).count).toBeNull();
    expect(corridorMeasure(legacy, { year: 2024, dayType: "weekday", band: 3 }, {}, null, [ONSV]).status).toBe("no_detail");
    expect(compatibleCorridorYears(2016, 2017, [CENACOM], [CENACOM], [], [])).toBe(false);
    expect(compatibleCorridorYears(2023, 2024, [ONSV], [ONSV], [], [])).toBe(true);
  });
});
