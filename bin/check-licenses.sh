#!/bin/sh
set -eu

go mod download
pnpm --dir internal/frontend install --frozen-lockfile
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT HUP INT TERM
mkdir -p "$scratch/pkg"
ln -s "$(go env GOMODCACHE)" "$scratch/pkg/mod"
export GOPATH="$scratch"
trivy fs --scanners license --format json --output "$scratch/licenses.json" .
python - "$scratch/licenses.json" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as report:
    results = json.load(report).get("Results", [])
for target in ("go.mod", "internal/frontend/pnpm-lock.yaml"):
    count = sum(len(item.get("Licenses", [])) for item in results if item.get("Target") == target)
    print(f"{target}: {count} license findings")
    if not count:
        raise SystemExit(f"No license findings for {target}")
PY
# Package-scoped licence exceptions. elkjs, which Mermaid 12 uses for its ELK layout, is
# "EPL-2.0 OR GPL-3.0-or-later". The owner decided on 2026-12-03 to allow it, and mo takes it
# under EPL-2.0. The rule matches only that package with that exact expression, so any other
# reciprocal licence still fails, and so does elkjs if its licence changes.
cat >"$scratch/license-exceptions.rego" <<'REGO'
package trivy

import rego.v1

default ignore := false

ignore if {
	input.PkgName == "elkjs"
	input.Name == "EPL-2.0 OR GPL-3.0-or-later"
}
REGO
trivy fs --scanners license --format table --exit-code 1 --severity UNKNOWN,MEDIUM,HIGH \
  --ignore-policy "$scratch/license-exceptions.rego" .
