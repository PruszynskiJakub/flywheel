# Flywheel

Flywheel is a runner that turns a GitHub issue into a pull request.
It is built for our software house.
It runs for a single dev on their own subscription.
Supported harnesses: Claude Code and Pi.

## Problem

- Nobody mines data or past sessions.
- There is no way to learn from mistakes or propose improvements.
- People use a few skills, but there are no guardrails and no shared knowledge.
- Nothing learns by itself.
- Little parallel work.
- Lots of manual work: typing obvious prompts just to steer the agent.
- Devs can't hand work to a worktree and do something else meanwhile.
- Delivery is not based on evidence.
- No project-level loops (periodic review, simplification, release).
- No standard across teams.
- Results depend on each person's initiative, observation and AI skills.
- Newcomers need friction and babysitting to join the process.

## Principles

- **Code decides, the agent acts.** Code chooses the next step. The agent works through its own commands.
- **No graphs, no workflow definitions.** We tried them, and they do not work.
- **Evidence before PR.** No proof, no PR.
- **Humans own the rules.** The system proposes changes. A human merges them.
- **No new steps for new needs.** A new need is met by a stated outcome, a skill and a check in code. Never by a new stage or role.

## Scope

Two separate parts:
1. **Spec creation:** the user writes the spec. Out of scope for now.
2. **Autonomous implementation:** spec to PR. This is the focus.

## Sources

- Tracker: GitHub Issues, in the same repo as the code.
- Forge: GitHub PRs.
- Tracker and forge are separate concepts in the design, even though both are GitHub today.

## Trigger

- One **global watch** per machine. It serves all of the dev's projects.
- A run starts in one of two ways:
  - The dev runs a command for one issue.
  - The dev adds a label to the issue.

## Spec

- Path: `.agents/specs/<issue-id>-<slug>/spec.md`.
- The spec author pushes it on a branch `spec/<issue-id>-<slug>`. Not on `main`.
- Code reads and checks the spec from that branch. The story branch is cut from `main` and the spec is carried onto it as its first commit.
- The spec reaches `main` in the same PR as the code.
- Format: Matt Pocock (Problem Statement, Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes).
- Added section: **Open unknowns**. It must be empty, or the run does not start.
- Code checks the spec before any work starts (agreed by no objection):
  - all sections are present;
  - user stories are numbered;
  - Testing Decisions name the seams.
- If the check fails, code comments on the issue and does not start the run.

## Slices

- Optional.
- Local markdown files with frontmatter, kept in the spec folder. Slices have no GitHub issues.
- No slices means one piece of work: one branch, one PR.
- If the work is too big for one run, the agent ends with `too-big`, and the author slices the spec.

## Branches and worktrees

- The story gets a worktree and a branch cut from main.
- Each slice gets a worktree and a branch cut from the story branch.
- A finished slice is merged into the story branch by code.
- The story branch becomes **one PR** to main.
- Slices that touch the same code run one after another.
- Each story gets its own worktree, named after its branch. It stays for every run of that story and is removed once the PR is open.

## Human checkpoints

- The agent asks when it is stuck.
- A human always reviews and merges the PR.
- There is no plan approval. The spec stands in for it.

## Agent commands

- `finish(outcome, summary)`: the only way to end a run. Outcomes: `ready`, `blocked`, `too-big`. Code refuses it while the git tree is dirty, checks fail or evidence is missing.
- `evidence(story, verdict, proof)`: records a verdict for one user story.
- `ask(question)`: posts the question on the issue and pauses the run. The dev's reply resumes it.
- `friction(note)`: records friction for the learning loop.
- `slice_done(slice)`: marks a slice as finished.

Only code pushes, comments, opens PRs and merges slices.

## Knowledge

- **The prompt states outcomes, not tools.** Example: "before `finish`, write `pr.md` with Summary, Evidence, Merge Danger." It never names a skill.
- **Know-how lives in skills** shipped in the Flywheel package. The agent finds them by their description.
- **Code checks the outcome.** For example, `finish` refuses while `pr.md` is missing.
- **Code names the situation** in the briefing (why this attempt). No graph picks instructions.

## PR

- The builder writes `pr.md` next to `spec.md` before `finish`, in the Matt Pocock / norn format: Summary (with a diagram, diff sketch or tree), Evidence (before/after), Merge Danger (`**Door:**`, `**Blast Radius:**`).
- `finish` refuses while `pr.md` is missing or lacks those sections.
- The reviewer treats a mismatch between `pr.md` and the code as a normal finding.
- After review passes, code pushes and opens a **draft PR** with `Closes #n`. CI runs on the PR.
- CI green: code fills in the final evidence and marks the PR ready. CI red: the PR stays a draft and the builder retries.
- PR body: `Closes #n`, then `pr.md` as written, then the evidence checklist collapsed (one short line per story).
- Screenshots are committed under the spec folder (`evidence/`), once per image, so the links work on GitHub.
- A ready PR is watched until it is merged or closed (as in limen). GitHub's merge state decides.
- Conflict, behind its base, or red CI: code merges the base into the branch, then a fresh builder resolves what is left. Review, push and CI run again on the same PR. Each repair uses one retry.
- Merged: the issue is done and its spec branch is deleted. Closed: the issue is done.
- A draft PR that already conflicts gets no CI from GitHub. It gets the same repair at once, before it is marked ready.

## Evidence

Taken from norn and limen:
- Each user story gets one verdict: pass, fail, person or unverified.
- QA runs the real interface. Screenshots are required for web. Every fail has a repro.
- Fast local checks pass and the git status is clean before `finish`.
- An independent reviewer checks the exact head commit. Its approval does not carry over to a new commit.
- CI is green on the head commit. Skipped or neutral checks do not count.
- The PR body says what was proven and what was not tested.

## Handoffs

- File: `handoffs.md`, a single file next to `spec.md`.
- Code writes it from `finish`. The agent never writes it directly.
- The whole document is rewritten on every `finish`.
- Each version is also posted as a comment on the issue, as a backup and history.
- It holds: goal, progress, next action, traceability (story → check → proof).
- The next run reads it first.
- Committed to the story branch. It stays on main after merge.
- **TBD:** handoffs for slices.

## Review

- File: `review.md`, next to `spec.md`. **Append-only.**
- Each round adds one section, which:
  - first gives a status for every open finding from earlier rounds: fixed, still open or withdrawn (with a reason);
  - then lists new findings.
- Findings keep stable IDs across rounds (R1, R2…).
- Review passes when a round ends with no open blocking findings. Minor findings are listed in the PR.
- Code stops and asks the dev when:
  - the same finding is still open after 3 rounds; or
  - 5 rounds have run in total (configurable).
- Each round is also posted as a PR comment.
- Committed to the story branch. It stays on main after merge.
- Each round, for humans only (no JSON; code keeps machine state locally):
  - heading: round, commit, verdict (Approve / Request changes), then a short reason;
  - **Earlier findings** with their status (from round 2 on);
  - **Spec** and **Standards** as separate sections, never re-ranked against each other;
  - each finding: ID, blocking or optional, file:line link, evidence, consequence, fix;
  - **Unverified**: what was not checked.
- Blocking: proven defects, broken project rules, missing required proof. Polish, speculation and code smells never block.

## Guardrails

- Hooks first. The isolation layer is designed so an OS sandbox can replace it later.
- The agent has no GitHub credentials. With hooks only, this is a rule, not something enforced.
- Hooks block writes to protected files: Flywheel config, `AGENTS.md`, skills, `spec.md`.
- Limits per run: time and retries. No cost limit.
- One run per issue, enforced by a lock (agreed by no objection).
- Each worktree gets its own ports or env offset (agreed by no objection).

## Parallelism

- Up to 6 runs at once per machine by default. Configurable.
- The cap is global across all projects.
- Slices count toward the cap.
- Extra work waits in a queue.

## Executors and runners

- An **executor** is a named profile of harness (Claude Code or Pi), model and thinking level.
- **Machine config defines the executors.** Only the dev knows what their machine and subscription can run.
- **Repo config binds roles to executor names.** It is committed. A list is a fallback chain, for example `builder: [strong, fast]`.
- If none of the named executors exists on a machine, `doctor` reports it and the run does not start.
- The reviewer runs on a different executor than the builder, when one exists.
- The **runner** is `headless` or `herdr`. It is a machine setting and can be overridden per run (`--runner herdr`). The default is `headless`.

## Briefing

The prompt guides; code enforces. The agent gets a goal, what done means and how to judge the hard moments. Mechanics (flags, formats, refusal rules) are disclosed when they matter: by refusals, hook denials and `flywheel agent help <topic>`.

1. **System prompt, one markdown file per role.** The builder's: the run's purpose, done, how to work, the standard of proof, what to do when the spec is unclear, a bug is not yours, a check fails, the work needs more than one run or time runs short. The reviewer's: verify, do not trust; two axes kept apart; the severity rule; later rounds and converging. One file per role.
2. **First message, by reference.** It names the files and says what each holds; the agent reads them. In order, empty parts left out: the role in one paragraph (who this agent is; the system prompt holds the rest); the task (the issue's GitHub link and how to read it, the spec, the repo's rules); the situation (only what exists, as facts code computed and pointers: repair, handoff, open finding ids, answers, CI); the attempt history (one line per earlier run); the run's facts (base, deadline, ports, the checks finish runs); and last, **Now**: what this run must do and what to read first, picked by code from the situation.
3. **On demand:** `flywheel agent help`, refusals, hooks, skills, and the files the prompt points to.
4. During a run, only append. Never rewrite earlier text.

**Converging.** Builder and reviewer both see the attempt history. When review has sent the change back twice, each gets a note to reconsider instead of repeat: the builder asks whether the findings share a cause and whether a simpler fix within scope settles them; the reviewer asks whether each open blocking finding is still a proven defect and withdraws what is not.

**Budget in view.** Each builder sees what is left: retries, continues, and that another run is not guaranteed. A run that goes 20 minutes without starting or finishing a tool is ended, long before its deadline.

**Ready-fast and nothing-to-do.** A change so small that the builder's tests and proof show all of it may skip review, on its first pass only; the PR says it was not reviewed, and the dev still merges. A builder that finds the spec already true finishes `nothing-to-do`, and the issue stops with its reason.

**Continue.** A builder on track but out of time finishes `continue`. Code starts a fresh builder from the branch and the handoff, without a review in between and without spending a retry, a few times per issue; past that the issue stops as too big for one PR.

Rules:
- The prompt states outcomes and never names skills.
- The agent reads the issue itself, from GitHub, with the one GitHub command it may run (`gh issue view`). Everything else on GitHub stays code's.
- Pass material by reference: name the file and what it holds. Do not paste it.
- Code enforces a hard size cap. Too big means the run stops.
- Each attempt gets a fresh session. A session is resumed only after an answer.
- Caching is a minor concern: each run is a fresh session, and roles run on different models. Only the system prompt is kept constant.
- **TBD:** turn off the dev's personal skills during runs.

## Learning loop

1. **Collect** during every run: friction notes, rejections, review findings, retries, time per stage.
2. **Mine** on a schedule, for patterns that repeat across runs.
3. **Propose** changes as a PR to skills, rules, `AGENTS.md` or the spec template.
4. A **human merges** them. Nothing is applied silently.

## Data

- Reviews and handoffs live in markdown files in the repo.
- All other run data stays local on the dev's machine.
- Local raw data is deleted after 30 days. Configurable.

## Project loops

- A loop is a schedule plus a skill.
- Every loop ends in an issue or a PR. Nothing goes straight to main.
- Candidates: learning, review sweep, simplification, release.

## Setup and standards

Follows limen's approach:
- Global machine config lists the repos the dev serves.
- `repo add` opens a setup PR with the committed project config.
- `doctor` checks the machine and each repo.
- Shared standards (skills, rules, spec template, loop skills) ship inside the Flywheel package. Updating Flywheel updates them.

## Interface

- **GitHub is the main surface.** Questions, handoffs, reviews and PRs land there. The dev answers there.
- Local CLI: `flywheel status`, `flywheel logs <issue>`.
- No dashboard for now.

## Success measures

Shown by `flywheel status --stats`, per project:
1. **Hands-off rate:** the share of issues that reach a PR with no `ask` and no human restart.
2. **Merge rate:** the share of PRs merged without a human rewriting the code.
3. **Review rounds** to converge, on average.
4. **Time** from label to PR.
5. **Repeat friction:** whether a friction note comes back after a learning PR fixed it.

## MVP

- Global watch, label trigger and a manual command.
- Spec check. One story worktree, no slices.
- Claude Code only.
- Agent commands `finish`, `evidence`, `ask`, `friction`.
- Code-written `handoffs.md` and `review.md`, with GitHub comments.
- Independent review with convergence. PR with an evidence checklist.
- Hooks guardrails. Time and retry limits.

**Later:** slices and parallel slices, Pi, project loops, the learning loop, a sandbox.

## Open questions


- How handoffs work for slices.
- Whether to turn off the dev's personal skills during runs.
- Whether cross-project mining is allowed.
- Exact time and retry limit values.
- Which project loops ship by default.
- Where Claude Code places its environment block, and how `--append-system-prompt` behaves in `-p` mode.
