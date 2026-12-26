#!/usr/bin/env bash
# Run offline checks before publishing any Pages artifact.
set -euo pipefail
cd "$(dirname "$0")/.."
python -m unittest discover -s tests -p test_v2.py -v
node --check web/app.js
node --test tests/dashboard.test.js
python -m json.tool web/data/predictions.json > /dev/null
