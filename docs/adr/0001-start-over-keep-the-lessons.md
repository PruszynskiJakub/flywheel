# 1. Start the code over; keep the MVP as a reference

Status: accepted · 2026-12-23

## What we saw

The MVP (`mvp`, same commit as `hub`) works: it has taken real stories to merged PRs in one repo and in a
hub. It taught us what the product must do. Its structure now makes each new need expensive:

- `src/core/act.ts` has 1264 lines. One action does many external writes.
- The hub came as a second path next to the first (`pushHub`, `readyHub`, `decideHubCi`,
  `decideHubLanding`).
- What a story is up to is spread over `phase`, `run.status`, and flags such as `reviewPending`,
  `prRoundsPosted`, `fastSha` and `stoppedIn`.

## Decision

Build again from `main` on a small kernel (records 2 to 8). The MVP branches stay as they are: a reference
for behaviour and a source of parts. Code moves over one part at a time, behind the new ports, with its
tests. Prompts, skills, the spec gate, the review ledger, the Bash reader in the guard (from `evals`), and
the `gh` and `git` wrappers are worth moving. `act`, `decide`, `gather` and `IssueState` are not.

## Cost

The MVP is the version that runs until the new one passes the same live stories. Fixes made to it
meanwhile have to be carried over by hand.

## Turned down

**Refactor in place.** The state model is what has to change, and everything in the MVP reads it.
