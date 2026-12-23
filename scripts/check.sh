#!/bin/sh
# Type check and every test file at the same time. Each file is its own process with its own temp folders.
cd "$(dirname "$0")/.." || exit 1
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
pids=""
bunx tsc --noEmit >"$out/types" 2>&1 & pids="$pids $!:types"
for file in $(find test -name '*.test.ts' | sort); do
	name=$(echo "$file" | tr / _)
	bun test --timeout 30000 "./$file" >"$out/$name" 2>&1 & pids="$pids $!:$name"
done
failed=0
for entry in $pids; do
	name=${entry#*:}
	if wait "${entry%%:*}"; then echo "ok    $name"; else echo "FAIL  $name"; cat "$out/$name"; failed=1; fi
done
exit $failed
