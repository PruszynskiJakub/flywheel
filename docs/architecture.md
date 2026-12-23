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
| `src/forge/` | Issues and PRs on GitHub over `gh`, and the texts people read there; later `glab`; the client wall | built |
| `src/world.ts` | Agents, git and GitHub put together: what the kernel sees and does | built |
| `src/run/` | Starting, watching and ending agents; the briefing; the Claude Code harness | built |
| `src/agent/` | The agent's commands, the finish gate, the review ledger, the guard | built |
| `prompts/`, `skills/` | What agents are told; the skills reach them as a Claude Code plugin | built |
| `src/intake/` | Config, spec gate, issue lock, label, opening a story | next |
| `src/view/` | Status, dashboard, tracing: readers of the journal | planned |

## Build order

Each step ends with something that can be shown to work.

1. **Kernel and journal.** Done: a simulated story goes from issue to merge, in one repo and in a hub, and
   survives a crash at any write.
2. **Git.** Done: the kernel takes a story through a conflict to `main` on real repositories in a temp
   folder, and ends the same when the watch dies after any git effect. Cloning members comes with intake.
3. **Runs.** Done: a real Claude Code builder and reviewer took a small story to `main` on a local repo. Scripted
   agents cover refusals, findings, questions, lost runs and a hub. Resuming a real session after an answer has
   not been tried live.
4. **Forge.** Done: scripted agents took a story through a real GitHub repo, with a question answered on the
   issue, a red CI run and a conflict repaired, and the merge.
5. **Intake and CLI.** Label or command to story. `doctor`, `status`, `logs`.
6. **Hub.** The client wall and member forges, live on the seedling repos. No kernel change expected; if one
   is needed, record 5 was wrong.
7. **Readers.** Tracing, dashboard and the reviewer evals from their branches, over the journal.

## A run's folder

`<home>/runs/<story>/<run>/` holds everything about one run. `run.json` is what it was given, `end.json` how it
ended. The agent's commands write the end, and the watch only reads it, so a watch that restarts misses nothing.
The `started/` folder decides who runs: whoever makes it is the agent, and a second start leaves.

An agent gets the environment without the watch's credentials, and only the MCP servers its repos set up. It
does load the dev's own Claude Code plugins and settings. The guard is a rule, not a sandbox.

## On GitHub

- Flywheel posts as the dev. A hidden mark in each comment names the effect and the story, which tells the two
  apart and keeps a comment from being posted twice.
- An answer counts only from someone with a role in the repo (owner, member or collaborator), never from a bot.
- Trouble while looking at a PR is recorded as something seen, so it holds up nothing else.
- Taking and freeing the issue lock and the label belongs to intake. Until the hub step brings the client wall,
  do not point this at a client's repo.

## Checks

`bun run check` runs the type check and every test file at the same time. A test file must not depend on
another one, and a test that needs repositories takes its own copy (`test/git/repos.ts`).

`bun test/run/live.ts [model]` takes one small story through real agents. It costs about two agent runs, so it is
started by hand.

`bun test/forge/live.ts <owner/name>` takes a story through the real GitHub with scripted agents, and costs no
model use. It starts `main` over in that repo, so it accepts only a name that ends in `-test`.
