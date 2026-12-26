# Isolated V2 accuracy experiment

This research branch does not change the dashboard, production engine, updater,
scheduled workflows or published forecasts. Existing release tests still guard
the production application. No experiment forecasts are sent to production.

## Fixed protocol (set before evaluating the holdout)

- Target: the dashboard's actual **Top 10 Any Order** definition; one hit per
  scored draw when any of the ten unique groups contains its three digits.
- Data: the same four official Texas Lottery CSV archives used by V2, through
  December 25, 2026 (Texas time). The report fingerprints the chronologically
  ordered outcomes. Past archive draws have no historical publication timing,
  so the simulation permits only draws scheduled earlier than the target, not
  the target itself; it is a historical walk-forward simulation, not live proof.
- Select one challenger on calendar year 2024 by highest Top 10 hits; ties use
  the stated candidate order. The baseline is the actual current V2 function.
- Evaluate **only** the frozen challenger and baseline on January 1, 2025 to
  December 25, 2026. This is a held-out period for this experiment, not a claim
  that nobody has previously inspected that public history.
- Both models see exactly the same earlier data. Candidates use short/long
  positional frequencies, pooled or session priors, stronger smoothing, and
  smoothed order-independent group frequencies. No lookahead, no fitting to
  holdout outcomes, no changes after seeing the holdout.
- Compare raw Top 1/5/10 hits, hit rates, fair coverage and paired disagreement
  counts. For Top 10, ten distinct groups can cover at most 60 of the 1,000
  equally likely ordered outcomes; the conservative fair benchmark is 6%.
- Historical screening pass requires validation improvement, holdout lift of
  at least 0.5 percentage points over V2, one-sided exact paired sign-test
  p < 0.05, and one-sided binomial p < 0.05 against the 6% fair benchmark.
  Those tests assume independent fair draws; this is only a screening rule.
  A small improvement or a single backtest is not a verified predictive edge.
- Even a historical screening pass is **not promotion approval**. Freeze the
  candidate and test prospectively on at least 500 genuinely pre-published
  future draws against V2 under the same definitions, without retuning. Review
  results with the owner before any change to production. If no candidate
  passes, keep V2 and keep the evidence separate.

## Run

```sh
python scripts/model_experiment.py
python -m unittest discover -s tests -p test_model_experiment.py -v
bash scripts/check_release.sh
```

Only the ignored local `reports/model_experiment.json` is written. Optionally
give `--archives <JSON>` to repeat using a saved mapping of session names to
[date, number] records. The aggregate historical report is committed under
`docs/` for review. The experiment never writes the production publication.

No model can reliably predict an independent fair lottery; a hit rate is not
profit. This experiment is about measuring and challenging a statistical model,
not making guarantees or recommending bets.


## Recorded result: December 25, 2026 cutoff

[Machine-readable results](model_experiment_2026-12-25.json)

The strongest validation challenger was `strong_shrinkage`, which keeps V2's
recent global/session windows but uses a stronger uniform digit prior. It
produced 77/1,256 Top 10 matches on validation versus V2's 76/1,256.

The fixed historical holdout contained 2,484 draws:

| Model | Top 10 hits | Top 10 rate | Top 5 hits | Top 1 hits |
| --- | ---: | ---: | ---: | ---: |
| Current V2 | 135 | 5.43% | 70 | 19 |
| Stronger shrinkage | 131 | 5.27% | 74 | 18 |
| Fair chance (expected) | 149.04 | 6.00% | — | — |

Top 10 lift was **-0.16 percentage points**, and the challenger failed the
historical screening rule. The raw Top 5 difference is not a reason to change
the prespecified primary metric. Neither model demonstrated a predictive
advantage over independent fair draws. **Do not merge a candidate into the
production engine.** The experiment, not a production model change, is the
deliverable. Any next experiment needs a fresh reserved period or genuine
prospective evaluation rather than tuning against this holdout again.
