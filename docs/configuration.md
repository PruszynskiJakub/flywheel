# Configuration

There are two files. `flywheel init` writes the first versions, and after that they are yours. After a change, run
`flywheel doctor`. A running watch reads them again on every pass.

| File | Who writes it |
|---|---|
| `~/.flywheel/config.yaml` | `init` makes it with your first repo, and adds one line for each further one. The rest of the file stays as it is. When it cannot add the line safely, for example because `repos` is written as `[...]` in one line, it prints the line for you to add |
| `.agents/flywheel.yaml` | `init` opens a PR with it. It never changes one that is there: do that by hand, like any other change to the repo |

## Your machine: `~/.flywheel/config.yaml`

```yaml
executors:
  strong: { harness: claude, model: opus, thinking: high }
  fast: { harness: claude, model: sonnet, thinking: medium }
repos:
  - { slug: acme/app, path: /Users/me/code/app }
cap: 2
```

| Key | Default | What it does |
|---|---|---|
| `executors` | | Names for a model and how hard it thinks (`off`, `low`, `medium`, `high`, `xhigh`, `max`). `harness` is `claude` (Claude Code) or `pi`: see below |
| `repos` | | The repos to serve: `owner/name`, and the full path of your clone |
| `cap` | 6 | How many agents work at once. Lower it if your subscription runs out |
| `notify` | | A command that runs when something waits for you. See below |
| `skills` | none | Folders of Claude Code skills that agents may use |
| `personal` | `false` | Whether agents in Claude Code get your own settings, skills and memory. It changes nothing for `pi` |
| `mayRead` | none | Files and variables that agents may see after all, such as `["~/.npmrc", $OPENAI_API_KEY]` |
| `mayWrite` | none | Folders outside the story that agents may write, such as `["~/.gradle"]` |
| `sandbox` | `commands` | `none` turns the sandbox off. See [safety](safety.md) |
| `busyPercent` | 80 | Above this load no agent starts. 100: never held back |
| `minFreePercent` | 5 | Below this much free disk no new story starts |
| `retentionDays` | 30 | How long the runs of a story are kept |
| `pollSeconds` | 30 | How often the watch looks |
| `bins` | from `PATH` | Other paths for `claude`, `pi`, `gh`, `glab` and `git` |

To be told on a Mac:

```yaml
notify: osascript -e 'display notification (system attribute "FLYWHEEL_TEXT") with title (system attribute "FLYWHEEL_TITLE")'
```

### A reviewer from another family

With [pi](https://pi.dev) installed and signed in, agents can use models of other providers, such as those of a Codex
subscription. Name the model as `pi --list-models` does, provider first:

```yaml
executors:
  opus: { harness: claude, model: claude-opus-5-6, thinking: high }
  codex: { harness: pi, model: openai-codex/gpt-6.1-sol, thinking: high }
```

Then `roles: { builder: [opus], reviewer: [codex] }` in the repo's config has Codex review what Claude built. The code goes to
that provider too.

`FLYWHEEL_HOME` puts all of Flywheel's files in another folder than `~/.flywheel`.

## A repo: `.agents/flywheel.yaml`

It counts only as it is on the base branch on GitHub. Your own copy is not read, with one exception: when the repo has no
setup yet, `init` puts the file from your checkout into the PR as it is.

`init` writes a short file. It leaves out what is a default, so that a better default in a later version reaches the repo:

```yaml
# How Flywheel works in this repo. It is read from the default branch.
roles:
  builder: [strong, fast]
  reviewer: [fast, strong]
checks: ["bun install --frozen-lockfile", "bun run check"]
```

Besides these it writes only `base` when the default branch is not `main`, `ci: false` when PRs do not wait for CI, and
`public: true` in a public repo. The same with more of the defaults written out:

```yaml
label: flywheel
base: main
roles:
  builder: [strong, fast]
  reviewer: [fast, strong]
checks:
  - bun install --frozen-lockfile
  - bun test
ci: true
```

| Key | Default | What it does |
|---|---|---|
| `roles` | | Executors for the builder and the reviewer, the preferred first. The reviewer is another one than the builder when there are two |
| `checks` | none | Commands that must pass before a builder may finish. They run in a fresh clone, so install packages first |
| `ci` | `true` | Whether a PR waits for CI. Without CI in the repo, set it to `false`, or the story stops |
| `public` | `false` | A public repo is served only with `true`, as agents then read what strangers write on an issue |
| `label` | `flywheel` | The label that starts work |
| `base` | `main` | The branch that PRs go to |
| `protected` | none | More files that agents may not change |
| `rules` | none | More files with rules. `AGENTS.md` and `CLAUDE.md` are found by themselves |
| `ports` | 3000, step 10 | Where the ports that stories get begin: `{ base: 3000, step: 10 }` |
| `limits` | | `runMinutes` 60, `stallMinutes` 20, `retries` 2, `continues` 3, `reviewRounds` 5, `sameFindingRounds` 3, `ciMinutes` 60, `silentMinutes` 10 |

## Several repos

One repo can hold the issues and specs for others. `init` does not ask about them: add them to the file by hand.

```yaml
members:
  - { name: api, repo: acme/api, checks: ["npm ci", "npm test"] }
  - { name: app, repo: group/app, gitlab: gitlab.example.com, checks: ["npm ci", "npm test"] }
  - { name: guide, repo: acme/guide, reference: true }
```

A spec then needs one more section. `reads` is for repos that agents only look at:

```markdown
## Repos

- `api`: changes
- `guide`: reads
Merge order: `api`
```

Each repo that changes gets its own PR. Try one repo first. GitLab has been tried only against a stand-in, not a real one.
[How a hub works](architecture.md#a-hub).
