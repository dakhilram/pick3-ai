# Pick3 AI V2

Static Texas Pick 3 research dashboard: [live site](https://dakhilram.github.io/pick3-ai/).

The production updater is `scripts/v2.py`. It reads the four [official Texas Lottery CSV archives](https://www.texaslottery.com/export/sites/lottery/Games/Pick_3/Winning_Numbers/download.html). A single lightweight positional-frequency engine scores all 1,000 ordered three-digit results. Recent global history forms a shared prior; each session adds a smaller adjustment. For Any Order, it sums the masses of distinct permutations and publishes ten unique groups per session. Exact, Any Order, Exact/Any, and Combo are interpretations of those same outcomes.

Draws are scheduled Monday–Saturday at 10:00 a.m., 12:27 p.m., 6:00 p.m., and 10:12 p.m. America/Chicago. One workflow is scheduled ten minutes after each draw (10:10 a.m., 12:37 p.m., 6:10 p.m., and 10:22 p.m. Central), Monday–Saturday, with no recovery schedule. GitHub Actions may start late or drop a scheduled run, and official results may appear late. A delayed result is picked up during the next normal check or an explicitly requested manual run. A row is processed only after its scheduled drawing and only when it is present in the official archive.

`web/data/predictions.json` is the single atomic publication. It contains the latest forecasts, every V2 publication snapshot, verified results, walk-forward historical rates, and forward rates. The updater scores the latest snapshot published before a draw, then generates fresh forecasts for all four sessions. Repeated runs with no new official draw leave the file unchanged. Previously published snapshots are retained unchanged.

Model probabilities are uncalibrated estimates. Fair-random benchmarks count the distinct ordered outcomes covered by each Any Order group. Historical walk-forward testing and actual published forward testing are labeled separately. No predictive advantage over fair independent draws is claimed.

The legacy `scripts/train.py` and `scripts/live_tracker.py` remain in the repository because older tests and the separate laptop backend may still depend on them. Neither is called by the V2 updater or dashboard. `scripts/package_site.py` publishes only active V2 assets and `predictions.json`; older data files remain in the repository as archives and are excluded from the deployed site.

## Manual official-result checks

The dashboard has two different controls. **Refresh Latest Results** reloads the
already-published dataset, without starting a GitHub workflow. **Run Official
Update on GitHub** opens the exact updater workflow in a separate tab. If a draw
is overdue, sign in with repository access, choose **Run workflow** on `main`,
and return to refresh the app after the job finishes. The workflow checks the
official archives and publishes only verified new results; if there is no new
result, it leaves the dataset unchanged. No access token is stored in the
public GitHub Pages frontend. Each successful updater run deploys the latest verified dataset, even if no new result was available.

## Monthly matches

The dashboard's Monthly matches panel defaults to the current Texas calendar month
and allows choosing earlier months. It lists actual results, the matching Any
Order group, rank, date, and scheduled Central draw time. Counts are based only
on completed results with stored pre-draw forecasts, not the current Top 10 or
walk-forward backtest. Each date/session counts once.

## Release safety

Use a feature branch and pull request for application changes. The PR check and
both Pages deployment paths run the offline release checks before packaging.
The previous live application and its publication are preserved at
`backup/pre-monthly-matches-20261226`. See [release and rollback guidance](docs/RELEASE_SAFETY.md)
to restore application code without overwriting newer forecast history.

## Verify locally

```text
python -m unittest discover -s tests -p test_v2.py -v
node --check web/app.js
python -m json.tool web/data/predictions.json
```

On Windows, Python's `zoneinfo` needs an installed IANA time-zone database, such as the `tzdata` package. GitHub's Ubuntu runner supplies one. Run `python scripts/v2.py` to check the official archives and publish new data. Serve `web/` as a static site to view the dashboard.
