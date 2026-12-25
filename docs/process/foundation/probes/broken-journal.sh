#!/bin/sh
# One good and one broken journal in a throwaway Flywheel home: what does `flywheel status` show?
h=$(mktemp -d); mkdir "$h/journal"
echo '{"type":"opened","story":"acme/home#1","home":"home","repos":[],"limits":{},"at":1}' > "$h/journal/acme%2Fhome%231.jsonl"
FLYWHEEL_HOME=$h bun "$(dirname "$0")/../../../../src/cli.ts" status; echo "one good journal: exit $?"
printf 'half a line of nothing\n' > "$h/journal/acme%2Fhome%232.jsonl"
FLYWHEEL_HOME=$h bun "$(dirname "$0")/../../../../src/cli.ts" status 2>&1; echo "one good and one broken: exit $?"
rm -r "$h"
