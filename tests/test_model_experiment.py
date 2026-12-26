import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import model_experiment as lab


class ModelExperimentTests(unittest.TestCase):
    def test_all_candidates_output_ten_unique_canonical_groups(self):
        for name in lab.SPECS:
            groups = lab.candidate_groups(name, ["700", "123", "456"] * 100,
                                          ["700", "049"] * 30)
            self.assertEqual(len(groups), 10)
            self.assertEqual(len(set(groups)), 10)
            self.assertTrue(all(g == "".join(sorted(g)) and len(g) == 3 for g in groups))
            rank, coverage = lab.evaluate(groups, groups[0][::-1])
            self.assertEqual(rank, 1)
            self.assertLessEqual(coverage, .060000001)

    def test_fair_prior_multiplicity_and_leading_zero(self):
        self.assertAlmostEqual(sum(lab.FAIR.values()), 1)
        self.assertEqual(lab.FAIR["007"], .003)
        self.assertEqual(lab.FAIR["123"], .006)
        self.assertEqual(lab.FAIR["000"], .001)
        result = lab.evaluate(["007", "123", "234", "345", "456", "567",
                               "678", "789", "019", "049"], "700")
        self.assertEqual(result[0], 1)

    def test_split_does_not_expose_targets_or_retune_on_holdout(self):
        # Tiny synthetic dates; seed a full warm-up to exercise the same path.
        start = datetime(2023, 1, 1, tzinfo=timezone.utc)
        warm = [(start, "morning", "2023-01-01", "123")] * 2400
        targets = [(start, "morning", "2024-01-01", "007"),
                   (start, "day", "2025-01-01", "999"),
                   (start, "night", "2025-01-02", "777")]
        picks = ["007", "123", "234", "345", "456", "567", "678", "789", "019", "049"]
        calls = []

        def candidate(name, global_rows, local_rows):
            calls.append((name, len(global_rows), global_rows[-1]))
            return picks

        def baseline(prior, session):
            calls.append(("baseline", len(prior), prior[-1][3]))
            return [{"group": group} for group in picks]

        with patch.object(lab, "candidate_groups", side_effect=candidate), patch.object(lab.v2, "rank", side_effect=baseline):
            selected, validation, holdout, _ = lab.walk_forward(warm + targets)
            self.assertEqual(set(validation), {lab.BASELINE, *lab.SPECS})
            self.assertEqual(selected, next(iter(lab.SPECS)))
            self.assertEqual(len(holdout), 2)
            holdout_calls = calls[len(lab.SPECS) + 1:]
            self.assertEqual(holdout_calls, [("baseline", 2401, "007"), (selected, 2401, "007"),
                                             ("baseline", 2402, "999"), (selected, 2402, "999")])

    def test_fixed_statistical_gate_never_auto_promotes(self):
        self.assertAlmostEqual(lab.binomial_upper(2, 2, .5), .25)
        self.assertAlmostEqual(lab.binomial_upper(2, 1, .5), .75)
        rows = [("2025-01-01", "morning", (None, .06), (1, .06))] * 20
        positive = lab.compare(rows, .01)
        self.assertTrue(positive["historical_screening_pass"])
        self.assertFalse(positive["promote_to_production"])
        self.assertFalse(lab.compare(rows, -.01)["historical_screening_pass"])
        equal = lab.compare([("2025-01-01", "day", (1, .06), (1, .06))] * 20, .01)
        self.assertFalse(equal["historical_screening_pass"])

    def test_overlapping_split_rejected(self):
        with self.assertRaisesRegex(ValueError, "disjoint"):
            lab.walk_forward([], ("2024-01-01", "2025-01-01"), ("2025-01-01", "2026-01-01"))


if __name__ == "__main__":
    unittest.main()
