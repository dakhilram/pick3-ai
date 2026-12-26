# Release and rollback

- The exact pre-monthly-matches production commit was
  `bfd2f65dfd02705e59b3621dd45e6e7777fe94df`, confirmed against the live
  `deployment.json`. Its snapshot is preserved on
  `backup/pre-monthly-matches-20261226`; leave this branch unchanged.
- Develop code on a separate branch. Open a PR against main and wait for
  the **Pick3 release checks** workflow. These checks are also run on both
  normal and updater-driven Pages deployments, on the same checkout used
  for the artifact. A failed check prevents that deployment, leaving the
  preceding Pages artifact live. The existing deployment verifier checks
  the actual live commit and asset hashes after deployment.
- Before release, run `bash scripts/check_release.sh` and
  `python scripts/package_site.py`. Serve the resulting `site-dist/` with
  `python -m http.server -d site-dist 8000`; check the dashboard and inspect
  the browser console, including refresh, date/month selection, and mobile.
- If a code release has already deployed and needs to be undone, branch from
  the **latest** main and revert only the offending application commit(s)
  (for a merge commit, use `git revert -m 1 <merge_sha>`). Review the diff
  and ensure it does not roll back `web/data/predictions.json` or forecast
  history since the prior release. Run the release checks, open a PR, merge
  after passing, and verify the live deployment marker and dashboard.
  Never force-push/reset main to an old baseline or restore an old dataset
  just to undo UI code. The backup branch is a recovery reference, not a
  replacement for new official draw data.
- The scheduled updater must retain its ability to append verified data.
  Do not impose a blanket branch restriction that prevents its data commits.
