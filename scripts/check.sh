#!/bin/sh
# The type check and every test file, a few at a time: the tests start many processes, and more at once
# than the machine has room for makes them slow and then wrong.
cd "$(dirname "$0")/.." || exit 1
# Without a place of its own named, mktemp on macOS leaves TMPDIR aside, and an agent may write nowhere else.
out=$(mktemp -d "${TMPDIR:-/tmp}/flywheel-check.XXXXXX") || exit 1
trap 'rm -rf "$out"' EXIT
cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
export out
one='
name=$(echo "$1" | tr / _)
if [ "$1" = types ]; then bunx tsc --noEmit; else bun test --timeout 30000 "./$1"; fi >"$out/$name" 2>&1
code=$?
[ $code = 0 ] && echo "ok    $name" && exit 0
echo "FAIL  $name"; cat "$out/$name"; exit 1'
# These start whole agents, and macOS lets nobody start a sandbox or `ps` from within a sandbox. CI runs them all.
agents="test/forge/story.test.ts test/intake/hub.test.ts test/intake/watch.test.ts test/run/credentials.test.ts test/run/pi.test.ts test/run/runs.test.ts test/run/sandbox.test.ts"
left=
[ "$(uname)" = Darwin ] && [ -n "$FLYWHEEL_SCRATCH" ] && left=$agents
for file in $left; do echo "left to CI, as it cannot run in an agent's sandbox: $file"; done
{ echo types; find test -name "*.test.ts" | sort | while read -r file; do case " $left " in *" $file "*) ;; *) echo "$file" ;; esac; done; } | xargs -P "$(((cores + 2) / 3))" -n 1 sh -c "$one" sh
