import type { ReactNode } from "react";

export const LETTERS = ["A", "B", "C", "D"];
export const COMPARISON_COLORS = ["#126d69", "#a8442e", "#555692", "#836123"];

export function ComparisonBars({ title, rows, max, format, metric = "estimate" }: {
  title: string;
  rows: { label: ReactNode; value: number | null }[];
  max: number;
  metric?: "estimate" | "observed";
  format: (value: number) => string;
}) {
  return (
    <section className="comparison-bars">
      <h3>{title}</h3>
      <ul>
        {rows.map(({ label, value }, i) => (
          <li key={i}>
            <span><span className="comparison-tag" style={{ background: COMPARISON_COLORS[i] }}>{LETTERS[i]}</span> {label}</span>
            <span className="bar-track" aria-hidden="true">
              {value !== null && <span className="bar-fill" style={{ left: 0, width: `${value / (max > 0 ? max : 1) * 100}%`, background: metric === "observed" ? "var(--chart-2)" : "var(--chart-1)" }} />}
            </span>
            <strong>{value === null ? "Sin dato" : format(value)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
