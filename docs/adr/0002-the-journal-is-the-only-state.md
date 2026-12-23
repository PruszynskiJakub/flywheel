# 2. The journal is the only state

Status: accepted · 2026-12-23

## What we saw

The MVP overwrites `issue.json` and `run.json`. Two files cannot change together, so `decide` carries
branches for "a crash in between lands here". Overwriting also loses the past: attempt history, tracing,
the dashboard and success measures each piece it together again from what is left.

## Decision

Each story has an append-only **journal** of **facts**: opened, intended, done, failed, ended, answered,
seen, stopped, resumed. What we know of a story is a pure fold over them (`fold`) and is never stored.

- What we see outside is recorded as a fact before it is acted on, and only when it is news. So every
  decision can be replayed from the journal alone.
- One writer: the watch. The CLI and agent commands leave files for it to pick up.
- JSON Lines on the dev's machine, synced to disk on every append. A torn last line is dropped. A broken
  line elsewhere is an error, because half a history leads to wrong decisions.
- Status, dashboard, tracing and measures are readers of the journal. None of them keeps its own record.

## Cost

Facts on disk outlive the code that wrote them, so a fact's meaning may not change; new needs add fields
or facts. Folding again on every step is wasteful, and fine at tens of facts per story.

## Turned down

**SQLite.** It gives transactions, but a transaction cannot cover GitHub, which is where the hard part is
(record 4). A text file can be read and repaired by hand.
