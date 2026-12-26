"""Offline challenger tournament for the V2 Top 10 Any Order metric.

This module never imports a publisher entry point, writes a forecast, or deploys.
The fixed validation/test periods and thresholds are documented before evaluation.
"""
import argparse
import hashlib
import itertools
import json
import math
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

import v2

ROOT = Path(__file__).resolve().parents[1]
VALIDATION = ("2024-01-01", "2024-12-31")
HOLDOUT = ("2025-01-01", "2026-12-25")
BASELINE = "current_v2"
# Tie break is this fixed order, not anything learned from the holdout.
CANDIDATES = (
    ("short_positional", "position", 120, 40, .25, 2.0),
    ("pooled_positional", "position", 960, 320, 0., 2.0),
    ("long_positional", "position", 960, 320, .25, 2.0),
    ("session_positional", "position", 960, 320, .50, 2.0),
    ("strong_shrinkage", "position", 240, 80, .25, 10.0),
    ("very_long_positional", "position", 2400, 800, .15, 2.0),
    ("group_frequency_960", "group", 960, 0, 0., 240.0),
    ("group_frequency_2400", "group", 2400, 0, 0., 600.0),
)
SPECS = {spec[0]: spec for spec in CANDIDATES}
ORDERS = tuple((int(n[0]), int(n[1]), int(n[2]), "".join(sorted(n))) for n in v2.ORDERS)
FAIR = {key: count / 1000 for key, count in Counter(row[3] for row in ORDERS).items()}
MAX_FAIR = .06


def position_masses(global_rows, local_rows, weight, alpha):
    def smoothed(rows, pos):
        counts = [alpha] * 10
        for number in rows:
            counts[int(number[pos])] += 1
        total = sum(counts)
        return [count / total for count in counts]
    result = []
    for pos in range(3):
        pooled = smoothed(global_rows, pos)
        local = smoothed(local_rows, pos)
        result.append([(1 - weight) * shared + weight * session for shared, session in zip(pooled, local)])
    return result


def candidate_groups(name, global_rows, local_rows):
    _, method, window, session_window, weight, alpha = SPECS[name]
    global_rows = global_rows[-window:]
    if method == "group":
        counts = Counter("".join(sorted(n)) for n in global_rows)
        # Fair prior apportioned per permutation, not uniformly over groups.
        masses = {group: (counts[group] + alpha * fair) / (len(global_rows) + alpha)
                  for group, fair in FAIR.items()}
    else:
        p0, p1, p2 = position_masses(global_rows, local_rows[-session_window:], weight, alpha)
        masses = defaultdict(float)
        for a, b, c, group in ORDERS:
            masses[group] += p0[a] * p1[b] * p2[c]
    return sorted(masses, key=lambda group: (-masses[group], group))[:10]


def evaluate(groups, actual):
    assert len(groups) == 10 and len(set(groups)) == 10
    canonical = "".join(sorted(actual))
    rank = groups.index(canonical) + 1 if canonical in groups else None
    return rank, sum(FAIR[group] for group in groups)


def walk_forward(ordered, validation=VALIDATION, holdout=HOLDOUT):
    """Select using only validation, then score the frozen challenger on holdout."""
    if validation[1] >= holdout[0]:
        raise ValueError("Validation and holdout must be disjoint and chronological")
    prior = []
    global_rows = []
    local_rows = defaultdict(list)
    validation_rows = defaultdict(list)
    test_rows = []
    selected = None
    timings = defaultdict(float)

    def forecast(name, session):
        before = perf_counter()
        if name == BASELINE:
            picks = [pick["group"] for pick in v2.rank(prior, session)]
        else:
            picks = candidate_groups(name, global_rows, local_rows[session])
        timings[name] += perf_counter() - before
        return picks

    for row in ordered:
        _, session, day, actual = row
        if day > holdout[1]:
            break
        if validation[0] <= day <= validation[1] and len(prior) >= 2400:
            for name in (BASELINE, *SPECS):
                validation_rows[name].append(evaluate(forecast(name, session), actual))
        elif holdout[0] <= day <= holdout[1] and len(prior) >= 2400:
            if selected is None:
                selected = select_challenger(validation_rows)
            # Calculate *both* forecasts before adding the target outcome.
            baseline = forecast(BASELINE, session)
            challenger = forecast(selected, session)
            test_rows.append((day, session, evaluate(baseline, actual), evaluate(challenger, actual)))
        prior.append(row)
        global_rows.append(actual)
        local_rows[session].append(actual)

    if selected is None or not test_rows:
        raise ValueError("Missing validation/holdout history")
    return selected, validation_rows, test_rows, timings


def select_challenger(validation_rows):
    if not validation_rows.get(BASELINE) or any(
            len(validation_rows.get(name, [])) != len(validation_rows[BASELINE]) for name in SPECS):
        raise ValueError("Validation requires complete equal-size samples")
    # Python max keeps the first encountered candidate on a tie.
    return max(SPECS, key=lambda name: sum(rank is not None for rank, _ in validation_rows[name]))


def metrics(rows):
    n = len(rows)
    hits = {f"top_{k}_hits": sum(rank is not None and rank <= k for rank, _ in rows) for k in (1, 5, 10)}
    return {
        "draws": n, **hits,
        **{f"top_{k}_rate": round(hits[f"top_{k}_hits"] / n, 8) if n else None for k in (1, 5, 10)},
        "fair_top_10_expected_hits": round(math.fsum(coverage for _, coverage in rows), 6),
    }


def binomial_upper(n, k, p):
    """Stable exact binomial upper tail, for the declared screening rule."""
    if k <= 0:
        return 1.
    if k > n:
        return 0.
    log_p = math.log(p)
    log_q = math.log1p(-p)
    lg_n = math.lgamma(n + 1)
    return min(1., math.fsum(math.exp(lg_n - math.lgamma(i + 1) - math.lgamma(n - i + 1)
                                    + i * log_p + (n - i) * log_q)
                             for i in range(k, n + 1)))


def compare(test_rows, validation_lift):
    baseline = metrics([row[2] for row in test_rows])
    candidate = metrics([row[3] for row in test_rows])
    n = len(test_rows)
    better = sum(b[0] is None and c[0] is not None for _, _, b, c in test_rows)
    worse = sum(b[0] is not None and c[0] is None for _, _, b, c in test_rows)
    lift = (candidate["top_10_hits"] - baseline["top_10_hits"]) / n
    paired_p = binomial_upper(better + worse, better, .5)
    fair_p = binomial_upper(n, candidate["top_10_hits"], MAX_FAIR)
    criteria = {
        "validation_improvement": validation_lift > 0,
        "holdout_lift_at_least_half_percentage_point": lift >= .005,
        "paired_p_below_0_05": paired_p < .05,
        "fair_p_below_0_05": fair_p < .05,
    }
    return {"baseline": baseline, "challenger": candidate,
            "lift_percentage_points": round(lift * 100, 6),
            "challenger_only_hits": better, "baseline_only_hits": worse,
            "one_sided_paired_p": round(paired_p, 8),
            "one_sided_fair_max_coverage_p": round(fair_p, 8),
            "historical_screening_criteria": criteria,
            "historical_screening_pass": all(criteria.values()),
            "promote_to_production": False,
            "prospective_confirmation_required": True}


def validate_archives(archives):
    if set(archives) != set(v2.SESSIONS):
        raise ValueError("Expected all four official draw sessions")
    for session, rows in archives.items():
        dates = set()
        for day, number in rows:
            parsed_day = datetime.strptime(day, "%Y-%m-%d").date().isoformat()
            if parsed_day != day or day in dates or number not in v2.ORDERS:
                raise ValueError(f"Invalid or duplicate archived draw: {session} {day}")
            dates.add(day)
        if not any(day >= HOLDOUT[1] for day in dates):
            raise ValueError(f"Archive missing holdout end: {session}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archives", type=Path, help="Optional cached official session-to-rows JSON")
    args = parser.parse_args()
    archives = json.loads(args.archives.read_text()) if args.archives else v2.fetch_official()
    validate_archives(archives)
    # 06:00 UTC is midnight Central on December 26; exclude subsequent results.
    ordered = v2.events(archives, datetime(2026, 12, 26, 6, tzinfo=timezone.utc))
    ordered = [row for row in ordered if row[2] <= HOLDOUT[1]]
    digest = hashlib.sha256(json.dumps([(r[1], r[2], r[3]) for r in ordered],
                                       separators=(",", ":")).encode()).hexdigest()
    selected, validation_rows, test_rows, timings = walk_forward(ordered)
    validation = {name: metrics(rows) for name, rows in validation_rows.items()}
    if validation[BASELINE]["draws"] < 600 or len(test_rows) < 1000:
        raise ValueError("Insufficient official samples in fixed evaluation periods")
    validation_lift = validation[selected]["top_10_rate"] - validation[BASELINE]["top_10_rate"]
    overall = compare(test_rows, validation_lift)
    by_session = {}
    for session in v2.SESSIONS:
        subset = [row for row in test_rows if row[1] == session]
        if len(subset) < 100:
            raise ValueError(f"Insufficient holdout samples for {session}")
        by_session[session] = {"baseline": metrics([r[2] for r in subset]),
                               "challenger": metrics([r[3] for r in subset])}
    by_year = {year: {"baseline": metrics([r[2] for r in test_rows if r[0].startswith(year)]),
                      "challenger": metrics([r[3] for r in test_rows if r[0].startswith(year)])}
               for year in ("2025", "2026")}
    report = {
        "experiment": "v2_top10_challenger_fixed_2026_12_25", "source": v2.BASE,
        "ordered_archive_sha256": digest, "ordered_draws": len(ordered),
        "validation_period": list(VALIDATION), "holdout_period": list(HOLDOUT),
        "candidate_specs": [list(spec) for spec in CANDIDATES],
        "selection_metric": "validation Top 10 Any Order hits, ties fixed candidate order",
        "selected_challenger": selected, "validation": validation,
        "holdout": overall, "holdout_by_session": by_session, "holdout_by_year": by_year,
        "combined_forecast_seconds_by_model": {name: round(t, 3) for name, t in timings.items()},
        "note": "Historical scheduled-order simulation. Archive publication timing is not available. "
                "Holdout is reserved in this run, not necessarily previously unobserved public history. "
                "No automatic promotion; no predictive advantage is claimed.",
    }
    output = ROOT / "reports" / "model_experiment.json"
    v2.save_atomic(output, report)
    print(json.dumps({"selected": selected, "validation": validation, "holdout": overall}, indent=2))
    print("Research report:", output.relative_to(ROOT))


if __name__ == "__main__":
    main()
