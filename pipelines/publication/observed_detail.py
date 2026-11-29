"""Publish de-identified case contributions using the existing fused allocation."""

import csv
import json
from collections import defaultdict
from pathlib import Path

from psycopg.types.json import Jsonb

from pipelines.fusion.events import fused_period_id, subtype


def case_groups(path: Path):
    groups = defaultdict(list)
    with path.open(encoding="utf-8", newline="") as handle:
        for event in csv.DictReader(handle):
            basis = event["location_basis"]
            precision = "district" if basis == "station_proxy" else event["precision"]
            case = {
                "type": subtype(event.get("collision_type")),
                "severity": event["severity"],
                "precision": precision,
                "location_basis": basis,
                "family": event["family"],
                "streets": (
                    [s.title() for s in event["matched_streets"].split("|") if s]
                    if precision in ("street", "intersection") and basis != "station_proxy"
                    else []
                ),
            }
            pid = fused_period_id(int(event["year"]), event["day_type"], int(event["band"]))
            groups[pid, "district-43", event["district_ubigeo"]].append({**case, "weight": 1})
            if basis != "station_proxy" and precision in ("point", "street", "intersection"):
                for cell, weight in json.loads(event["allocation"]).items():
                    if weight > 0:
                        groups[pid, "grid-1km", cell].append({**case, "weight": weight})
    for key, cases in groups.items():
        counts = defaultdict(float)
        for case in cases:
            counts[case["type"]] += case["weight"]
        yield (*key, dict(counts), cases)


def publish(cur, run_id: str, path: Path) -> bool:
    cur.execute("DELETE FROM observed_case_group WHERE run_id = %s", (run_id,))
    if not path.is_file():
        return False
    cur.execute("SELECT period_id FROM run_period WHERE run_id = %s", (run_id,))
    periods = {row[0] for row in cur.fetchall()}
    with cur.copy(
        """COPY observed_case_group
        (run_id, period_id, representation_id, unit_id, by_type, cases) FROM STDIN"""
    ) as copy:
        for pid, rep, unit, counts, cases in case_groups(path):
            if pid in periods:
                copy.write_row((run_id, pid, rep, unit, Jsonb(counts), Jsonb(cases)))
    return True
