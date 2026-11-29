import type { Counts } from "../api/types";
import { fmtCount, fmtValue } from "../lib/format";
import { rankedCounts, TYPE_LABEL } from "../lib/records";

export function SubtypeBars({ counts, total, limit, color, legacy = false }: {
  counts: Counts;
  total: number | null;
  limit?: number;
  color?: string;
  legacy?: boolean;
}) {
  const rows = rankedCounts(counts).slice(0, limit);
  if (!rows.length) return <p className="muted small">Cero registros en este corte.</p>;
  return (
    <ul className="subtype-bars">
      {rows.map(([key, value]) => (
        <li key={key}>
          <span>{key === "otro" && legacy ? "Otro o sin clasificar" : TYPE_LABEL[key] ?? key}</span>
          <strong>{value < 0.05 ? fmtValue(value, 4) : fmtCount(value)}{total && total > 0 ? ` · ${fmtValue(value / total * 100, 1)} %` : ""}</strong>
          {total !== null && total > 0 && (
            <span className="bar-track" aria-hidden="true">
              <span className="bar-fill" style={{ left: 0, width: `${Math.min(100, value / total * 100)}%`, background: color ?? "var(--chart-2)" }} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
