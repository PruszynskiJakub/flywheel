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
the machine's cap: work under way goes first, then the oldest. `tick` keeps nothing in memory between ticks.

Four stories are looked at side by side, so the others move on while one forge does not answer. New agents, and the next
tick, still wait until all have been looked at. Moving stories on, and all work on this machine's clones and agents, is
done one at a time.

A story whose PRs are green and only wait for a merge is looked at every five minutes instead of on every pass, as each
look at a story with one PR takes four of the 5000 requests that GitHub allows in an hour. So a merge, a new conflict, a
closed issue or a change asked for is noticed up to five minutes later. When the watch starts, it looks at all of them at once.

## Layout

| Path | Holds | Status |
|---|---|---|
| `src/kernel/` | Facts, fold, decide, tick | built |
| `src/store/` | The journal on disk | built |
| `src/exec.ts` | Running a command to its end | built |
| `src/git/` | Workspaces, revisions, base merges, pushes | built |
| `src/forge/` | Issues on GitHub over `gh`, PRs there or on a GitLab over `glab`, and the texts people read there | built |
| `src/disk.ts`, `src/load.ts` | How much room is left, and how busy the machine is | built |
| `src/service.ts` | The launchd file that keeps the watch running | built |
| `src/secrets.ts` | Tokens in what is about to leave the machine | built |
| `src/notify.ts` | Telling the dev that something waits for them | built |
| `src/wall.ts` | The client wall: what a member repo must not learn. Asked by git's push and by the forge | built |
| `src/world.ts` | Agents, git and the forges put together: what the kernel sees and does | built |
| `src/run/` | Starting, watching and ending agents; the sandbox; the briefing; the harnesses, Claude Code and pi | built |
| `src/agent/` | The agent's tools, the finish gate, the review ledger, the guard | built |
| `prompts/` | What agents are told | built |
| `src/run/skills.ts` | The dev's skills, copied into each run as a Claude Code plugin | built |
| `src/init/` | `flywheel init`: the setup PR, the label and the repo's entry in the machine config. What it suggests and writes (`rules.ts`), what is there already (`look.ts`), what it asks (`questions.ts`) | built |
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
   agents cover refusals, findings, questions, lost runs and a hub. Resuming a real session was tried by itself,
   with the same flags, and not yet within a story.
4. **Forge.** Done: scripted agents took a story through a real GitHub repo, with a question answered on the
   issue, a red CI run and a conflict repaired, and the merge.
5. **Intake and CLI.** Done: `flywheel watch` took a labelled issue on a real repo to a merged PR, with real
   agents and a review finding fixed on the way. `run`, `status`, `logs`, `doctor`. `flywheel init`
   opens a repo's setup PR: run against a stand-in for GitHub, and not tried on a real one yet.
6. **Hub.** Done: a story changed the API and the app of the seedling repos, and three PRs merged, with real agents.
   The kernel's rules did not change. One fact grew: going on after a stop takes over what the configs now say about
   each repo's CI.
   Members on a GitLab: built, and run against a stand-in for GitLab. Not tried on a real one yet.
7. **Readers.** Tracing, dashboard and the reviewer evals from their branches, over the journal.

## A run's folder

`<home>/runs/<story>/<run>/` holds everything about one run. `run.json` is what it was given, `end.json` how it
ended. The agent's commands write the end, and the watch only reads it, so a watch that restarts misses nothing.
The `started/` folder decides who runs: whoever makes it is the agent, and a second start leaves.

A run is prepared beside the passes of the watch (`src/run/preparations.ts`,
[record 17](adr/0017-runs-are-prepared-in-the-background.md)): clone, fetch, check out, launch. Each pass asks how it stands.
Meanwhile it takes one of the places for agents. A stop, or a closed issue, ends it. After a restart it begins again.

An agent gets the environment without the watch's credentials, and only the MCP servers its repos set up. The
dev's own Claude Code settings, skills, plugins and memory are off, unless the machine config says `personal: true`.

An executor with `harness: pi` runs in pi, for models of other providers. An extension holds it to the same guard, sandbox and
tools ([record 18](adr/0018-agents-may-run-in-pi.md)).

What agents do get is the skills in the folders that the machine config names, such as `skills: [~/skills/engineering]`,
copied into `skills/` in the run's folder. Every agent has all of them and chooses for itself
([record 14](adr/0014-agents-choose-from-the-devs-skills.md)).

**The sandbox** ([record 16](adr/0016-commands-run-in-a-sandbox.md), proposed; on macOS tried on one small story only). Every
command runs in one, made by `src/run/sandbox.ts`. Claude Code runs outside, and its file tools are held to the same files by the
guard.

| | A builder's commands | A reviewer's commands |
|---|---|---|
| Clones of the story that change | read, write, commit | read, write; no commits |
| `.git/config`, `.git/hooks`, `.claude/` | read | read |
| `$FLYWHEEL_SCRATCH`, the story's own `~` | write | write |
| The run's folder | read | read |
| System and toolchains | read | read |
| All else of the dev's: files, logins, processes on Linux | not there | not there |
| Network | open | open |

Two exceptions on macOS, for pnpm and for programs that watch files: commands can write pnpm's lock files in `/tmp`, and
can learn the names of files that change anywhere, not what is in them.

Agents hand in through the tools of an MCP server (`src/agent/mcp.ts`), which runs outside and writes to the run's
folder. The watch checks what it finds there before it acts on it. In the machine config, `mayRead: ["~/.npmrc",
$OPENAI_API_KEY]` and `mayWrite: ["~/.gradle"]` open more, and `sandbox: none` turns it off. Then macOS only hides the
usual logins ([record 13](adr/0013-macos-keeps-agents-from-credentials.md)).

A reviewer gets the output of the checks that `finish` ran, when the code is still the same, and is asked not to run them
all again. It is asked, not stopped. CI runs everything once more in any case.

A run that repairs CI finds the log of each failed job in `ci/<repo>/`, up to its error and without secrets. When a
log cannot be had, the file says why, and the run starts all the same.

The repos' rule files are read from the base branch and copied to `rules/`, so a story is not judged by rules it
changed itself. `finish` refuses `ready` when a protected file has changed, however that came about,
or when a story is recorded as `fail`.

An agent that dies before it used a tool costs no retry, and holds back all others on the machine until one gets
through ([record 11](adr/0011-agents-that-cannot-work-are-unreachable.md)). One that stops in good order but does not say how it
went is asked once, in the same session, at no cost. After that it counts as lost.

## How the work goes

`flywheel status --stats` counts, per project, from the journals: how many stories came to a PR with no question and no
stop, how often agents asked or a story stopped, review rounds, and the time from taking an issue to its first PR that
is ready. Two of the vision's measures are missing: whether a person rewrote the code before the merge, which no fact
says, and whether friction comes back after a fix.

`flywheel friction` lists what agents noted. After `retentionDays` a story's runs are deleted, all but these notes.

## Secrets

Every push looks through all new commits, and every PR text and comment is looked through as well: for the shapes of
common tokens, and for the tokens of `gh`, `glab` and the environment. `evidence`, `ask`, `finish` and `review` ask the
same first. A push or a PR text with a secret is refused; in a comment the secret is taken out. What it cannot see:
pictures and other binary files, a login kept elsewhere that has no known shape, and what an agent sends out itself.

## Telling the dev

`notify` in `~/.flywheel/config.yaml` is a command for `sh`. It runs when a story starts to wait for the dev (a question,
a stop, a PR to merge), when agents cannot work, and when a forge or a git server could not be reached for half an hour, as
with a login that expired. The last is told once for all that waits then. The command finds what happened in
`$FLYWHEEL_WHAT`, `$FLYWHEEL_TITLE`, `$FLYWHEEL_TEXT` and `$FLYWHEEL_URL`. On a Mac, for example:

```yaml
notify: osascript -e 'display notification (system attribute "FLYWHEEL_TEXT") with title (system attribute "FLYWHEEL_TITLE")'
```

The journal says what the dev has been told, so a restart repeats nothing. A command that fails is tried three times.

## When the machine has trouble

- **A config that cannot be read.** The watch goes on with the config as it was before, says so once, and starts
  nothing new on it. Only a watch that has just started has nothing to go back to; it waits until the config is fixed.
- **A full disk.** Below `minFreePercent` (5) no new story starts. Work under way goes on, and requests are kept.
- **A busy machine.** Before an agent starts, the watch looks at the processor for four seconds, and at the memory. Above
  `busyPercent` (80), or with less than 10% of the memory free, none starts, whoever causes it. Agents start at least a
  minute apart, so that each shows in the load first. After ten minutes in which none started or ended, one goes ahead.
  `flywheel status` says when agents are held back. `busyPercent: 100` turns all of this off. Agents at work are not
  slowed down: for that there is `cap`.
- **A damaged journal**, or one with facts of a newer Flywheel. Only its own story stands still, and `flywheel status`
  names the file. Nothing is guessed.
- **Programs an agent left running** end with its run, also detached ones: they are known by `FLYWHEEL_RUN_DIR` in their
  environment, so nothing of the dev's is touched. macOS hides that for its own tools (`sleep`, `sh`), which are missed.
  A daemon that an agent started and other stories use as well, such as `adb`, ends too.
- **The watch dies.** Agents live on, and the next watch finds them. To have macOS start it at login and again when it
  dies:

  ```sh
  flywheel service > ~/Library/LaunchAgents/local.flywheel.watch.plist
  launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.flywheel.watch.plist   # start
  launchctl bootout gui/$(id -u)/local.flywheel.watch                                  # stop
  ```

  The file holds the PATH of the shell that wrote it, so write it again when tools move.
- **Another machine is gone** and still holds an issue: `flywheel doctor` lists such locks, and `flywheel unlock <issue>`
  frees one. Work that the other machine did not push is only there.

## On GitHub

- Flywheel posts as the dev. A hidden mark in each comment names the effect and the story, which tells the two
  apart and keeps a comment from being posted twice.
- An answer counts only from someone with a role in the repo (owner, member or collaborator), never from a bot.
- A public home is served only when its config says `public: true`: agents read what anyone writes on the issue.
- Trouble while looking at a PR is recorded as something seen, so it holds up nothing else.

## From issue to story

- `flywheel watch` looks at each repo in `~/.flywheel/config.yaml`: issues with the label, and requests that
  `flywheel run` left in `inbox/`. The watch is the only writer of journals.
- The spec is read from the branch `spec/<issue>-<slug>`. When it is not ready, the issue says why, once per version,
  and the story starts by itself once it is fixed.
- The issue, branch and spec version are written in the journal when the story opens. Configs are read again on
  every pass, so a changed check or model counts from the next run.
- `flywheel run` on a stopped story goes on with it. A spec that changed since is taken, and proof for the old one
  no longer counts. A builder always works on it before anything ships.
- To ask for a change, request changes on the PR, or start a comment with `Flywheel:` there or on the issue. A builder
  gets it when the run under way has ended, and a reviewer has to confirm it ([record 10](adr/0010-the-devs-word-goes-first.md)).
- Any other comment on the issue or the home's PR by someone with a role is shown to the next run of each kind. It asks
  for nothing by itself, and an agent that is at work does not see it.
- Commits that someone else pushes to a PR stop the story. `flywheel run` takes them in and has all of it reviewed
  ([record 12](adr/0012-going-on-takes-in-what-others-pushed.md)).
- `flywheel stop` ends a story's agent on the next pass, and `flywheel run` goes on with it.
- Closing the issue ends the story, and its agent with it. The spec branch goes only once its spec is merged.
- After the merge the issue is closed if GitHub has not done it, and the story branch goes from every repo where its PR
  merged, unless someone has pushed to it since.
- `flywheel status` asks GitHub for issues that have the label and no story yet, so a new one shows at once.
- An issue is taken only when an agent can start on it here, so that another machine may take it. `flywheel status` says
  when there is no room, and when a repo's config is broken.
- An issue has one story at a time; `owner/name#42~2` is its second. A lock on origin keeps other machines away.
- The MVP uses the same home folder, watch lock and issue locks, so the two never work side by side.

## A hub

A home whose config lists `members` is a hub. No code asks whether a story is in one: its journal lists its repos,
and that is the only difference.

- The spec's `Repos` section says which members change, which are only read, and the merge order. Flywheel clones a
  member itself, under `clones/`, before the first run that needs it. That may take half an hour.
  A member lives on the home's host unless its `remote` says otherwise.
- All members' PRs are marked ready as soon as they are green. The merge order is told, not enforced. The home's PR
  is marked ready when they have merged, and its merge ends the story.
- A member whose PR has merged is only read from then on. A conflict or red CI in another starts one repair for all
  that is blocked.
- A home with members waits for no CI on its own PR, unless its config says `ci: true`.
- A changed spec may not change the list of repos of a story under way.

**A member on a GitLab** says so in the home's config: `{ name: api, repo: group/sub/api, gitlab: gitlab.example.com }`.
It is cloned from `git@<host>:<repo>.git` unless `remote` says otherwise, and `glab` must be signed in to that host.

- While the host cannot be reached, the story waits, and goes on by itself when the VPN is back.
- CI is the MR's latest pipeline. One that waits for a manual job counts as not finished.
- Missing approvals do not hold a story up: they are for people to give.
- GitLab carries out lines such as `/merge` in a text. Flywheel puts a space in front of them.

**The client wall.** Nothing that goes to a member may name the home, its issue or `.agents/`. Every push looks at all
new commits (messages, file names, added lines), and every PR text is looked at before it is sent. `finish` asks the
same questions first, so that the agent fixes it. What it cannot see:

- the branch name, which holds the issue's number and the spec's short name;
- pictures and other binary files;
- a bare `#7` in code, and a home whose name is one plain word (`doctor` says so);
- a text that gives the home away in other words. The reviewer is asked to look for that.

Not there yet, though the vision has it: a member's screenshots and final review on its own PR, a team that marks
its PRs ready itself, a home on GitLab, and shared resources that one run at a time may hold.

## Checks

`bun run check` runs the type check and the test files, a few at a time. A test file must not depend on
another one, and a test that needs repositories takes its own copy (`test/git/repos.ts`).

GitHub runs the same on Linux for every PR and for `main` (`.github/workflows/ci.yml`). On macOS it runs for a
release, and when started by hand, with `gh workflow run CI --ref <branch>`. It fails where the sandbox does not work, as the tests of it
would be left out there.

`bun test/run/live.ts [model]` takes one small story through real agents. It costs about two agent runs, so it is
started by hand.

`bun test/forge/live.ts <owner/name>` takes a story through the real GitHub with scripted agents, and costs no
model use. It starts `main` over in that repo, so it accepts only a name that ends in `-test`.

`bun test/forge/live-gitlab.ts <host> <name-test>` does the same for one MR on a GitLab, in a private project of your own.

`bun test/intake/live.ts <owner/name>` is the whole thing for real: the watch, GitHub and Claude Code, with a
change asked for on the PR. It costs about four agent runs, and has the same rule for the repo's name.

## A release

1. Set `version` in `package.json`, add a section for it to `CHANGELOG.md`, and change the version in the README's install command.
2. When that is on `main`: `git tag v0.3.0 && git push origin v0.3.0`.

`.github/workflows/release.yml` runs all tests on Linux and macOS, installs the package, and publishes it as a GitHub release.
Nothing goes to npm: `private` in `package.json` prevents it.
