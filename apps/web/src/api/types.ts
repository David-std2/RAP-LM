// DTOs of the read API v1 (docs/api/contract.md). Keep in sync with
// apps/api/src/raster_api/v1/schemas.py; the contract test checks the API side.

export type UnitType = "cell" | "district";
export type RiskLevel = "low" | "medium" | "high";
export type Availability = "estimated" | "no_result" | "outside_source_coverage";
export type DayType = "weekday" | "weekend";

export interface LevelBand {
  level: RiskLevel;
  min_index: number;
  max_index: number;
  label: string;
}

export interface Legend {
  threshold_set_id: string;
  version: string;
  method: string;
  bands: LevelBand[];
  no_result_label: string;
}

export interface RunSummary {
  run_id: string;
  is_demo: boolean;
  model_family: string;
  dataset_version_id: string;
  target_definition_id: string;
  population: string;
  value_unit: string;
  published_at: string | null;
}

export interface Meta {
  contract_version: string;
  run: RunSummary;
  legend: Legend;
  scope_notice: string;
  generated_at: string;
}

export interface Period {
  period_id: string;
  year: number;
  day_type: DayType;
  time_band: number;
  start_date: string;
  end_date: string;
  start_hour: number;
  end_hour: number;
  granularity: string;
  label: string;
  partition: string;
  observing_sources: string[];
}

export interface UnitRef {
  unit_id: string;
  unit_type: UnitType;
  display_name: string;
  district_id: string;
  district_name: string;
  area_km2: number;
}

export interface Observed {
  events: number | null;
  pedestrians_injured: number | null;
  pedestrians_deceased: number | null;
}

export interface RiskResult {
  unit: UnitRef;
  period: Period;
  run_id: string;
  availability: Availability;
  indicator_value: number | null;
  value_unit: string;
  risk_index: number | null;
  risk_level: RiskLevel | null;
  historical_average: number | null;
  observed: Observed;
  severity: Component;
  exposure: Component;
  breakdown: Breakdown | null;
}

/** Secondary risk component on its own frozen percentile scale (D-10). */
export interface Component {
  value: number | null;
  index: number | null;
}

/** Historical record counts by severity class and collision subtype. */
export interface Breakdown {
  severity: Record<"fatal" | "nonfatal" | "material_only" | "unknown", number>;
  type: Record<"atropello" | "atropello_fuga" | "choque_y_atropello" | "otro", number>;
  vehicle?: Record<VehicleClass, number> | null;
  service?: Record<"publico" | "particular" | "carga" | "no_identificado", number> | null;
  factor?: Record<FactorClass, number> | null;
}

export type FactorClass =
  | "velocidad"
  | "conductor_alcohol"
  | "conductor_conducta"
  | "peaton_conducta"
  | "peaton_alcohol"
  | "senalizacion"
  | "iluminacion"
  | "via_mal_estado"
  | "vehiculo"
  | "clima"
  | "otro"
  | "sin_causa";

export type VehicleClass =
  | "auto"
  | "camioneta"
  | "combi_minibus"
  | "bus"
  | "carga"
  | "moto"
  | "mototaxi"
  | "bicicleta"
  | "no_identificado";

export interface LevelCounts {
  low: number;
  medium: number;
  high: number;
  no_result: number;
}

export interface PeriodList {
  meta: Meta;
  data: Period[];
}

export interface RiskList {
  meta: Meta;
  filters: Record<string, unknown>;
  counts: LevelCounts;
  data: RiskResult[];
}

export interface ComparisonItem {
  result: RiskResult;
  index_difference: number | null;
}

export interface Comparison {
  meta: Meta;
  mode: "spatial" | "temporal";
  comparable: boolean;
  reason: string | null;
  reference: string;
  items: ComparisonItem[];
}

export interface Source {
  source_id: string;
  publisher: string;
  name: string;
  url: string | null;
  licence: string;
  captured_at: string | null;
  coverage_start: string | null;
  coverage_end: string | null;
  spatial_coverage: string;
  population: string;
  incorporated: boolean;
  exclusion_reason: string | null;
}

export interface Variable {
  variable_id: string;
  label: string;
  unit: string;
  source_id: string | null;
  reference_period: string;
  description: string;
  incorporated: boolean;
}

export interface Limitation {
  limitation_id: string;
  dimension: string;
  description: string;
}

export interface Provenance {
  meta: Meta;
  run: Record<string, unknown> & { run_id: string; metrics: BenchmarkMetrics; split: unknown };
  target: Record<string, string>;
  sources: Source[];
  variables_by_group: Record<"occurrence" | "severity" | "exposure" | "context", Variable[]>;
  limitations: Limitation[];
  coverage: { spatial: string; published_years: number[]; periods: number };
  result_context: {
    unit: UnitRef;
    period: Period;
    availability: Availability;
    observing_sources: string[];
    observed: Observed;
  } | null;
}

export interface ErrorMeasures {
  district_mae: number;
  cell_mae: number;
  cell_deviance: number;
  capture_top10: number;
}

export interface EvaluationRow {
  family: string;
  year: number;
  observed_events: number;
  located_events: number;
  model: ErrorMeasures;
  baseline: ErrorMeasures | null;
  relative_improvement_pct: number | null;
  note?: string;
}

export interface BenchmarkMetrics {
  selected_variant: string;
  selection_rule: string;
  candidates: Record<string, { best_validation_nll: number; test?: EvaluationRow[] }>;
  validation: EvaluationRow[];
  test: EvaluationRow[];
  reporting_factor: Record<string, number>;
}

export interface UnitFeature {
  type: "Feature";
  id: string;
  properties: {
    unit_id: string;
    unit_type: UnitType;
    display_name: string;
    district_id: string;
    district_name: string;
    area_km2: number;
    row: number | null;
    col: number | null;
  };
  geometry: GeoJSON.MultiPolygon | GeoJSON.Polygon;
}

export interface UnitCollection {
  type: "FeatureCollection";
  features: UnitFeature[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}

export interface SeriesUnit {
  unit_id: string;
  display_name: string;
  district_id: string;
  risk_index: (number | null)[];
  risk_level: (RiskLevel | null)[];
  indicator_value: (number | null)[];
  observed_events: (number | null)[];
}

export interface Series {
  meta: Meta;
  unit_type: UnitType;
  day_type: DayType;
  time_band: number;
  years: number[];
  period_ids: string[];
  units: SeriesUnit[];
}

export interface CorridorProps {
  corridor_id: string;
  district_id: string;
  district_name: string;
  street: string;
  length_km: number;
  events: number;
  events_per_km: number;
  rate_adj?: number; // smoothed events per km over the city network
  rank: number;
  cumulative_event_share: number;
  injured: number;
  deceased: number;
  mean_risk_index: number | null;
  by_family: Record<string, number>;
  by_year: Record<string, number>;
  by_type?: Counts | null;
  by_cut?: Record<string, Record<string, Counts>> | null;
  by_subperiod: number[];
  located_via: Record<string, number>;
  by_vehicle?: Record<string, number> | null;
  by_factor?: Record<string, number> | null;
}

export type Counts = Record<string, number>;
export type Coverage = Record<string, Record<string, [string, string]>>;

export interface ObservedCases {
  run_id: string;
  status: "available" | "unpublished" | "outside_coverage";
  total_cases: number | null;
  by_type: Counts | null;
  cases: {
    type: string;
    severity: string;
    precision: string;
    location_basis: string;
    family: string;
    streets: string[];
    weight: number;
  }[];
}

export interface MapReference {
  run_id: string;
  district_name: string | null;
  street: string | null;
}

export interface CorridorCollection {
  type: "FeatureCollection";
  run_id: string;
  coverage?: Coverage | null;
  located_years?: string[] | null;
  features: { type: "Feature"; id: string; properties: CorridorProps; geometry: GeoJSON.MultiLineString }[];
}

export interface Explanation {
  meta: Meta;
  unit_id: string;
  unit_type: UnitType;
  years: number[];
  observing_family: string[];
  expected_events: number[];
  observed_events: number[];
  attribution_year: number;
  attribution_groups: string[];
  attribution_pct: number[];
  whatif_factors: number[] | null;
  whatif: Record<string, number[]> | null;
  saliency: [string, number][] | null;
  context_profile?: [string, number, number][] | null;
}

export interface TrainingPoint {
  0: number;
  1: number;
  2: number;
}

export interface SearchRow {
  variant: string;
  hidden: number;
  dropout: number;
  lr: number;
  validation_E: number;
  validation_nll: number;
  best_epoch: number;
}

export interface ModelCardDto {
  meta: Meta;
  card: {
    run_id: string;
    model_family: string;
    variant: string;
    members: number;
    parameters: number;
    layers: string[];
    input_channels: string[];
    tensor_shapes: Record<string, number[]>;
    config: Record<string, number | string>;
    split: Record<string, Record<string, number[]>>;
    weights_sha256: string;
    code_commit_sha: string;
    torch: string;
    elapsed_seconds: number;
    training_curves: Record<string, [number, number, number][] | null>;
    search: SearchRow[] | null;
    reporting_factor: Record<string, number>;
    selection_rule?: string;
    high_level: HighLevelRow[] | null;
    reproducibility: Record<string, unknown> | null;
    prioritisation?: PrioritisationRow[] | null;
    noise_ceiling?: NoiseCeilingRow[] | null;
    evaluation?: EvaluationBlock | null;
  };
  benchmark: BenchmarkMetrics & { search?: SearchRow[]; selected_config?: SearchRow };
  corridor_summary: {
    corridors: number;
    events_assigned: number;
    events_not_on_corridor: number;
    total_length_km: number;
    concentration: Record<string, number>;
  } | null;
}

export interface RankingScores {
  auc: number;
  average_precision: number;
  capture_top5?: number;
  capture_top10: number;
  capture_top20?: number;
  lift_top10: number;
}

export interface PrioritisationRow {
  fold: string;
  test_year: number;
  cells: number;
  positive_cells: number;
  cell_year: { model: RankingScores; historical_average: RankingScores; random_expected: RankingScores };
  district_year: {
    model_spearman: number;
    baseline_spearman: number;
    model_top10_overlap: number;
    baseline_top10_overlap: number;
  };
}

export interface NoiseCeilingRow {
  fold: string;
  year: number;
  baseline_mean: number;
  model_mean: number;
  noise_floor: number;
  max_improvement_pct: number;
  achieved_improvement_pct: number;
}

export interface Confusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
}

export interface Ranking {
  k: number;
  precision_at_k: number | null;
  average_precision: number | null;
  capture_top10?: number;
  at_validation_threshold?: Confusion;
}

export interface HighLevelRow {
  family: string;
  year: number;
  partition?: "validation";
  units: number;
  reference_high: number;
  base_rate?: number;
  model: Confusion;
  baseline?: Confusion;
  model_ranking?: Ranking;
  baseline_ranking?: Ranking;
  validation_thresholds?: { model: number | null; baseline: number | null };
  annual_cell?: { cells: number; positives: number; model: Ranking; baseline?: Ranking };
}

export interface ForecastRow {
  unit_id: string;
  display_name: string;
  district_id: string;
  district_name: string;
  risk_index: number;
  risk_level: RiskLevel;
  index_low: number;
  index_high: number;
  previous_index: number;
  expected_events: number | null;
}

export interface ForecastDto {
  meta: Meta;
  unit_type: UnitType;
  horizon_year: number;
  last_observed_year: number;
  horizon_years: number[];
  day_type: DayType;
  band: number;
  data: ForecastRow[];
}

/** Out-of-sample evidence of the published procedure (D-17, D-18). */
export interface EvalScores {
  district: { mae: number; deviance: number; spearman: number; capture_top20: number };
  all_located?: { auc: number; average_precision: number; capture_top5: number; capture_top10: number; capture_top20: number; positives: number };
  precise?: { auc: number; average_precision: number; capture_top5: number; capture_top10: number; capture_top20: number; positives: number };
}
export interface EvaluationBlock {
  protocol: string;
  note: string;
  tests: { family: string; year: number; population: string; model: EvalScores; historical: EvalScores }[];
  horizons: { family: string; last_observed: number; target: number; horizon: number; model: EvalScores; historical: EvalScores }[];
  ablation: { arm: string; label: string; cenacom_2016: { mae: number; average_precision: number; auc: number }; onsv_2023: { mae: number; average_precision: number; auc: number } }[];
}
