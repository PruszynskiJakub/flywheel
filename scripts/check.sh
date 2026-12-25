#!/bin/sh
# The type check and every test file, a few at a time: the tests start many processes, and more at once
# than the machine has room for makes them slow and then wrong.
cd "$(dirname "$0")/.." || exit 1
out=$(mktemp -d) || exit 1
trap 'rm -rf "$out"' EXIT
cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
export out
one='
name=$(echo "$1" | tr / _)
if [ "$1" = types ]; then bunx tsc --noEmit; else bun test --timeout 30000 "./$1"; fi >"$out/$name" 2>&1
code=$?
[ $code = 0 ] && echo "ok    $name" && exit 0
echo "FAIL  $name"; cat "$out/$name"; exit 1'
{ echo types; find test -name "*.test.ts" | sort; } | xargs -P "$(((cores + 2) / 3))" -n 1 sh -c "$one" sh
