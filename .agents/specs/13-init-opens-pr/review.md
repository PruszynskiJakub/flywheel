# Review

## Round 1 (the slices) — home 72a7a32 — Approve

### Spec

No findings.

### Standards

No findings.

### Unverified

Nothing.

## Round 2 — home 13ec951 — Request changes

### Earlier findings

Nothing was open.

### Spec

- **R1 · blocking** — `home/src/intake/config.ts:257`: Reproduced with `TMPDIR="$FLYWHEEL_SCRATCH" bun test "$FLYWHEEL_SCRATCH/reviewer.test.ts"` (output: scratch/reviewer.log): default branch `trunk` has no setup, while a legacy `main` branch has one. `init --yes` opens the setup PR to trunk and origin/HEAD correctly points to trunk. Nevertheless, `status` omits the waiting message, `doctor` reports `ok ... config: base main`, and `watch --once` comments on a labelled issue before the PR is merged. The loop continues to origin/main when the authoritative default branch lacks the file. → Stories 19 and 20 fail: the repo is served before the approval merge, and status/doctor conceal the pending setup PR by reading another branch's configuration. → Make an existing default-branch ref authoritative: when it lacks the setup file, return `absent` instead of searching other branches. Retain fallback discovery only when the default ref cannot be resolved, and preserve explicit configured-base handling. Add a process regression with default trunk and a legacy main setup: status/doctor must name the pending PR and watch must leave the issue untouched until merge.
- **R2 · non-blocking** — `home/app.txt:1`: The branch adds app.txt containing only two identical lines, `work of 3-builder`; it is unrelated to the init specification or its tests. → An unexplained working artifact is included in the shipped change. → Remove home/app.txt from the change.

### Standards

No findings.

### Unverified

- Real-terminal presentation: reviewed the scripted terminal transcripts instead; this sandbox cannot allocate a pseudo-terminal.

## Round 3 — home d8e2ee1 — Approve

### Earlier findings

- R1 fixed: A resolvable origin/HEAD without a setup now returns absent instead of falling through to main/master. Independently ran real init, status, doctor and watch --once against a local origin with default trunk and a legacy main setup: before merge both readers name the PR and watch adds no comment; after merge watch notices the issue and doctor reads base trunk. Also verified missing/dangling origin/HEAD fallback and explicit configured-base delegation. Scratch reviewer.test.ts: 2 pass, 19 assertions. Read the passing check logs, added regressions and before/after proof; pr.md accurately describes the change.
- R2 fixed: home/app.txt is deleted and is absent from the branch's net change against origin/main.

### Spec

No findings.

### Standards

No findings.

### Unverified

- Real-terminal presentation remains unverified; the builder used scripted terminal input rather than a pseudo-terminal.
