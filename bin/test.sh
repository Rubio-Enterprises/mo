#!/bin/sh
set -eu
mkdir -p reports/test reports/coverage

# The dependency licence policy (bin/check-licenses.sh) is one JUnit case. It runs on Linux, in the Dev Image that
# carries Trivy; the declared macOS test leg runs only the tests. A failing policy fails this script after the tests.
licences=0
if [ "$(uname -s)" = Linux ]; then
  log="$(bin/check-licenses.sh 2>&1)" || licences=$?
  printf '%s\n' "$log"
  failure=''
  if [ "$licences" -ne 0 ]; then
    escaped="$(printf '%s' "$log" | tr -d '\000-\010\013\014\016-\037' | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g')"
    failure="<failure message=\"the dependency licence policy failed\">$escaped</failure>"
  fi
  cat >reports/test/licenses.xml <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="1" failures="$((licences != 0))">
  <testsuite name="licenses" tests="1" failures="$((licences != 0))">
    <testcase classname="licenses" name="Go and frontend dependency licences pass the Trivy policy">$failure</testcase>
  </testsuite>
</testsuites>
EOF
fi

(
  set --
  set -eu
  gotestsum --junitfile reports/test/go.xml -- -covermode=count -coverprofile=reports/coverage/go.out -count=1 ./... "$@"
)
bin/test-ts.sh
bin/coverage-summary.sh
node --test --test-reporter=spec --test-reporter=junit --test-reporter-destination=stdout --test-reporter-destination=reports/test/coverage-reporter.xml .github/scripts/coverage-report.test.cjs
exit "$licences"
