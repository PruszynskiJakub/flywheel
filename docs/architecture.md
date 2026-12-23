# Architecture

How Flywheel is built. What it is for is in [vision.md](vision.md); why it is built this way is in
[adr/](adr/README.md).

## Primitives

| Primitive | What it is |
|---|---|
| **Fact** | Something that happened. Never changed once written. |
| **Journal** | One story's facts, in order. The only state. |
| **Story** | What the facts add up to. Computed, never stored. |
| **Revision** | The exact state of the work across repos. What proof is about. |
| **Run** | One agent process: a role, a cause, and one end. |
| **Effect** | One repeatable operation outside, named by the result it wants. |
| **Decision** | Do an effect, wait, stop for the dev, or over. |

A new need should be met by a new fact, effect or rule. If it seems to need a new primitive, write a record
first.

## The loop

```
          observe (news only)            fold                 decide
World ───────────────────────▶ Journal ───────▶ Story ───────────────────▶ Decision
  ▲                               ▲                                            │
  │                               └── intended, then done or failed ◀──┐       │
  └───────────────────────────────────── perform ──────────────────────┴───────┘
```

`tick` runs this once for every story, moving each on until it waits. Starting a run also needs room under
the machine's cap: work under way goes first, then the oldest. Nothing is kept in memory between ticks.

## Layout

| Path | Holds | Status |
|---|---|---|
| `src/kernel/` | Facts, fold, decide, tick | built |
| `src/store/` | The journal on disk | built |
| `src/exec.ts` | Running a command to its end | built |
| `src/git/` | Workspaces, revisions, base merges, pushes | built |
| `src/forge/` | Tracker and forge over `gh`; later `glab`; the client wall | planned |
| `src/run/` | Supervisor, harnesses, runners, briefing | next |
| `src/agent/` | The agent's commands, the finish gate, the guard | planned |
| `src/intake/` | Config, spec gate, issue lock, opening a story | planned |
| `src/view/` | Status, dashboard, tracing: readers of the journal | planned |

## Build order

Each step ends with something that can be shown to work.

1. **Kernel and journal.** Done: a simulated story goes from issue to merge, in one repo and in a hub, and
   survives a crash at any write.
2. **Git.** Done: the kernel takes a story through a conflict to `main` on real repositories in a temp
   folder, and ends the same when the watch dies after any git effect. Cloning members comes with intake.
3. **Runs.** One real Claude Code builder and reviewer on a local repo, with the finish gate and the guard.
4. **Forge.** Draft PR to merge on a GitHub test repo. From here Flywheel does what the MVP does for one repo.
5. **Intake and CLI.** Label or command to story. `doctor`, `status`, `logs`.
6. **Hub.** The client wall and member forges, live on the seedling repos. No kernel change expected; if one
   is needed, record 5 was wrong.
7. **Readers.** Tracing, dashboard and the reviewer evals from their branches, over the journal.

## Checks

`bun run check` runs the type check and every test file at the same time. A test file must not depend on
another one, and a test that needs repositories takes its own copy (`test/git/repos.ts`).
