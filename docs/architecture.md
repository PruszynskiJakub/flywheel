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
| `src/intake/` | Configs, the spec check, the issue lock, opening a story | built |
| `src/watch.ts` | The long-running process: intake, then a tick | built |
| `src/view/` | Status, logs, doctor; later the dashboard and tracing: readers of the journal | built in part |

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
5. **Intake and CLI.** Done: `flywheel watch` took a labelled issue on a real repo to a merged PR, with real
   agents and a review finding fixed on the way. `run`, `status`, `logs`, `doctor`. Not there yet: `repo add` with its
   setup PR, and `status --stats`.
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
- Until the hub step brings the client wall, a home that lists members is refused.

## From issue to story

- `flywheel watch` looks at each repo in `~/.flywheel/config.yaml`: issues with the label, and requests that
  `flywheel run` left in `inbox/`. The watch is the only writer of journals.
- The spec is read from the branch `spec/<issue>-<slug>`. When it is not ready, the issue says why, once per version,
  and the story starts by itself once it is fixed.
- The issue, branch and spec version are written in the journal when the story opens. Configs are read again on
  every pass, so a changed check or model counts from the next run.
- `flywheel run` on a stopped story goes on with it. A spec that changed since is taken, and proof for the old one
  no longer counts.
- Closing the issue ends the story. The spec branch goes only once its spec is merged.
- An issue has one story at a time; `owner/name#42~2` is its second. A lock on origin keeps other machines away.
- The MVP uses the same home folder, watch lock and issue locks, so the two never work side by side.

## Checks

`bun run check` runs the type check and the test files, a few at a time. A test file must not depend on
another one, and a test that needs repositories takes its own copy (`test/git/repos.ts`).

`bun test/run/live.ts [model]` takes one small story through real agents. It costs about two agent runs, so it is
started by hand.

`bun test/forge/live.ts <owner/name>` takes a story through the real GitHub with scripted agents, and costs no
model use. It starts `main` over in that repo, so it accepts only a name that ends in `-test`.

`bun test/intake/live.ts <owner/name>` is the whole thing for real: the watch, GitHub and Claude Code. It costs two
to four agent runs, and has the same rule for the repo's name.
