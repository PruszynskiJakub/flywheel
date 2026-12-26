# Flywheel

Flywheel is a runner that turns a GitHub issue into a pull request: in one repo, or across the repos of a home (see Home and members).
It is built for our software house. Its first real project is softnet.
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

## Home and members

- A **home** is the repo that holds the issues, the specs, Flywheel's own files (`handoffs.md`, `review.md`, `pr.md`, evidence), skills, standards and learnings.
- A **member** is a code repo that a story may change. Each member has its own forge.
- A **reference** is a member that is read only: runs may read it, and code never branches or changes it.
- **One repo is a home whose only member is itself.** Every rule below holds for both patterns. Only the hub pattern has to keep the two apart.
- Home is a role, not a separate repo: Flywheel does not need a hub to run.
- The home's committed config lists its members: name, remote, forge, writable or reference, and the checks to run in each.

**The client wall.** In the hub pattern nothing from home reaches a member:
- Flywheel's files stay in home. Member commits, PR or MR bodies and comments never name the home, its issue or `.agents/` paths.
- Code checks this before every push and every forge write, and refuses on a match. It is not left to the prompt.
- Member repos keep their own `AGENTS.md`, `CLAUDE.md`, skills and checks. Home does not copy them.

Found in softnet (home `softnet-home` on GitHub, members `cezar` and `eurobanknet-api` on SoftNet GitLab, references `drukbanknet` and `manager`). Limen has no answer here: it splits the outcome into one issue per repo and links them outside Limen.

## Sources

- Tracker: GitHub Issues, in the home.
- Forge: per member. GitHub PRs or GitLab MRs (through `glab`).
- Tracker and forge are separate concepts in the design. In softnet they differ: the tracker is GitHub, the forge is GitLab.
- A forge that cannot be reached (VPN off, expired token) pauses the runs that need it. It never counts as a failure or a retry. `doctor` names the cause.

## Trigger

- One **global watch** per machine. It serves all of the dev's projects.
- A run starts in one of two ways:
  - The dev runs a command for one issue.
  - The dev adds a label to the issue.

## Spec

- Path: `.agents/specs/<issue-id>-<slug>/spec.md`, in the home.
- The spec author pushes it on a branch `spec/<issue-id>-<slug>` of the home. Not on `main`.
- Code reads and checks the spec from that branch. The home's story branch is cut from `main` and the spec is carried onto it as its first commit.
- The spec reaches the home's `main` in the home PR. In one repo that is the same PR as the code.
- Format: Matt Pocock (Problem Statement, Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes).
- Added section: **Open unknowns**. It must be empty, or the run does not start.
- Added section in the hub pattern: **Repos**. The members the story changes, the references it reads, and the merge order when the order matters (for example `eurobanknet-api` before `cezar`).
- Code checks the spec before any work starts (agreed by no objection):
  - all sections are present;
  - user stories are numbered;
  - Testing Decisions name the seams;
  - each repo under Repos is a configured member.
- If the check fails, code comments on the issue and does not start the run.

## Slices

- Optional. The builder judges the size of the spec before it builds. When it has several parts that could be built and checked on their own, that run only slices, a reviewer checks the slices, and a fresh run builds from them ([record 15](adr/0015-a-large-spec-is-sliced-and-checked-first.md)). The author may also push slices with the spec.
- Local markdown files in `slices/`, in the spec folder. Slices have no GitHub issues.
- No slices means one piece of work: one branch, one PR.
- If the work needs more than one run, the agent ends with `continue` and a fresh run carries on. If the spec is too big for one PR, the agent ends with `too-big`, and the author slices the spec.

## Branches and worktrees

- The story gets one branch, `<issue-id>-<slug>`, with the same name in the home and in every member it changes. Each is cut from that repo's main.
- The story gets one folder, `.agents/worktrees/<issue-id>-<slug>/`, with one worktree per repo: `home/` and one per changed member. In one repo the folder holds a single worktree.
- The agent works from the story folder. It reads the spec and Flywheel's files in `home/` by path, and references from their clones. Nothing is copied into a member.
- Each slice gets a worktree and a branch cut from the story branch of its member.
- A finished slice is merged into the story branch by code.
- Each story branch becomes **one PR** (or MR) to main, per changed repo.
- Slices that touch the same code run one after another.
- The story folder stays for every run of that story and is removed once its PRs are ready. A later repair re-creates it from the branches.
- A story starts from main only. A story that needs another story's unmerged work waits until that work merges. No stacked PRs (proposed).

## Human checkpoints

- The agent asks when it is stuck.
- A human always reviews and merges the PR.
- No person approves a plan: the spec stands in for that. A reviewer agent checks the slices of a large one.

## Agent commands

- `finish(outcome, summary, next)`: the only way for a builder to end a run. Outcomes: `ready`, `ready-fast`, `sliced`, `continue`, `blocked`, `too-big`, `nothing-to-do`. Code refuses it while the git tree is dirty and, for `ready` and `ready-fast`, while checks fail or evidence is missing.
- `evidence(story, verdict, proof)`: records a verdict for one user story.
- `ask(question)`: posts the question on the issue and pauses the run. The dev's reply resumes it.
- `friction(note)`: records friction for the learning loop.
- `review(statuses, findings, unverified)`: the reviewer's only way to end its run. Code decides the verdict from the findings.
- `help(topic)`: prints the details the prompt leaves out (evidence, finish, pr, review, repair).
- `slice_done(slice)`: marks a slice as finished (with slices, later).

Only code pushes, comments, opens PRs and merges slices.

## Knowledge

- **The prompt states outcomes, not tools.** Example: "before `finish`, write `pr.md` with Summary, Evidence, Merge Danger." It never says which skill to use.
- **Know-how lives in the dev's skills**, in folders the machine config names. Every agent has all of them and chooses by their description ([record 14](adr/0014-agents-choose-from-the-devs-skills.md)).
- **Code checks the outcome.** For example, `finish` refuses while `pr.md` is missing.
- **Code names the situation** in the briefing (why this attempt). No graph picks instructions.

## PR

- The builder writes `pr.md` next to `spec.md` before `finish`, in the Matt Pocock / norn format: Summary (with a diagram, diff sketch or tree), Evidence (before/after), Merge Danger (`**Door:**`, `**Blast Radius:**`).
- `finish` refuses while `pr.md` is missing or lacks those sections.
- The reviewer treats a mismatch between `pr.md` and the code as a normal finding.
- After review passes (or after a first-pass `ready-fast`, which skips review), code pushes and opens a **draft PR** with `Closes #n`. CI runs on the PR.
- CI green: code fills in the final evidence and marks the PR ready. CI red: the PR stays a draft and the builder retries.
- PR body: `Closes #n`, then `pr.md` as written, then the evidence checklist collapsed (one short line per story).
- Screenshots are committed under the spec folder (`evidence/`), once per image, so the links work on GitHub.
- A ready PR is watched until it is merged or closed (as in limen). The forge's merge state decides.
- Conflict, behind its base, or red CI: code merges the base into the branch, then a fresh builder resolves what is left. Review, push and CI run again on the same PR. Each repair uses one retry.
- Merged: the issue is done and its spec branch is deleted. Closed: the issue is done.
- A draft PR that already conflicts gets no CI from GitHub. It gets the same repair at once, before it is marked ready.
- A red check the change did not cause (for example a security policy on a library the diff does not touch) is not retried. Code asks the dev.

**In the hub pattern:**
- `pr.md` stays in home and tells the whole story. For each changed member the builder also writes `pr-<member>.md`, in the client's terms. `finish` refuses while one is missing or names the home.
- Each member PR body: that member's `pr-<member>.md`, the evidence checklist for its stories, and `Related:` with the sibling PRs and the merge order. No `Closes #n`: the issue lives in home.
- Screenshots stay committed in home. Code uploads each member's own screenshots to its PR through the forge.
- Review rounds are posted on the home issue. A member PR gets only the final review, checked by the client wall.
- Who marks a member PR ready is set per home: Flywheel on green CI, or the team (softnet: the team).
- Code opens the **home PR** with the spec and Flywheel's files, linking the member PRs. It is marked ready once every member PR has merged, and the dev merges it.
- The issue is done when every member PR has merged. A closed member PR stops the story and asks the dev.
- Each member PR is watched and repaired on its own. A merge in one member that breaks a sibling starts that sibling's repair.

## Evidence

Taken from norn and limen:
- Each user story gets one verdict: pass, fail, person or unverified.
- QA runs the real interface. Screenshots are required for web. Every fail has a repro.
- Fast local checks pass and the git status is clean before `finish`.
- An independent reviewer checks the exact head commit. Its approval does not carry over to a new commit. The one exception is a first-pass `ready-fast`; its PR says it was not reviewed.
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
- Review passes when a round ends with no open blocking findings. Non-blocking findings are listed in the PR.
- Code stops and asks the dev when:
  - the same finding is still open after 3 rounds; or
  - 5 rounds have run in total (configurable).
- Each round is also posted as a PR comment.
- Committed to the story branch. It stays on main after merge.
- Each round, for humans only (no JSON; code keeps machine state locally):
  - heading: round, commit, verdict (Approve / Request changes). The verdict is computed by code from the findings; there is no summary, the sections are enough;
  - **Earlier findings** with their status (from round 2 on);
  - **Spec** and **Standards** as separate sections, never re-ranked against each other;
  - each finding: ID, blocking or non-blocking, file:line link, evidence, consequence, fix;
  - **Unverified**: what was not checked.
- Blocking: proven defects, broken project rules, missing required proof. Polish, speculation and code smells never block.

## Guardrails

- Hooks first. The isolation layer is designed so an OS sandbox can replace it later.
- The agent gets no GitHub token in its environment, and the hook denies every `gh` command except reading an issue of its own repo (`gh issue view`). The machine's `gh` login still exists, so with hooks only this is a rule, not something enforced.
- The dev's other logins (files, and keys in the environment) are kept from the agent by macOS. The machine config can allow some.
- Hooks block writes to protected files: Flywheel config, `AGENTS.md`, `CLAUDE.md`, `.claude/`, skills, and the spec's `spec.md`, `handoffs.md` and `review.md`. They also block `git push` and `--no-verify`.
- Limits: time per run, 20 minutes without a tool starting or finishing, retries, `continue`s, review rounds and the CI wait. No cost limit.
- One run per issue, enforced by a lock (agreed by no objection).
- Each worktree gets its own ports or env offset (agreed by no objection).
- In the hub pattern the agent gets no forge token for any member (`glab` included). It may write only in the story folder. References are read only.
- The client wall is checked in code before every push and forge write (see Home and members).

## Parallelism

- Up to 6 runs at once per machine by default. Configurable.
- The cap is global across all projects.
- Slices count toward the cap.
- Extra work waits in a queue.
- **Exclusive resources.** A machine config may name a resource only one run can hold at a time, such as a shared local stack on fixed ports (softnet's `just up`: Oracle, PostgreSQL, Cezar). A run that needs it takes it and gives it back. Others wait. Runs that do not need it are not held up.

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
- The prompt states outcomes and ties no skill to a role or a step. The first message lists all there are.
- The agent reads the issue itself, from GitHub, with the one GitHub command it may run (`gh issue view`). Everything else on GitHub stays code's.
- Pass material by reference: name the file and what it holds. Do not paste it.
- Code enforces a hard size cap. Too big means the run stops.
- Each attempt gets a fresh session. A session is resumed only after an answer.
- Caching is a minor concern: each run is a fresh session, and roles run on different models. Only the system prompt is kept constant.
- The dev's personal settings, skills, plugins and memory are off during runs, so a run is the same on every machine. `personal: true` in the machine config turns them on.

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
- Global machine config lists the homes the dev serves. In one repo, the home is the repo.
- `repo add` opens a setup PR in the home with the committed project config, members included. Members get nothing committed.
- `doctor` checks the machine, the home, and each member: its clone, its forge login (`gh` or `glab`), and whether its forge can be reached (VPN).
- Shared standards (rules, spec template) ship inside the Flywheel package. Updating Flywheel updates them.

## Interface

- **The home's tracker is the main surface.** Questions, handoffs, reviews and the home PR land there. The dev answers there.
- Member forges get only their PRs, in the client's terms.
- Local CLI: `flywheel status`, `logs`, `run`, `stop`, `unlock`, `doctor`, `service`.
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
- Agent commands `finish`, `evidence`, `ask`, `friction`, `review`, `help`.
- Code-written `handoffs.md` and `review.md`, with GitHub comments.
- Independent review with convergence. PR with an evidence checklist.
- Hooks guardrails. Limits on time, silence, retries, continues and review rounds.
- Repair of a PR that conflicts or goes red, until it is merged or closed.

**Next, for softnet:** the hub pattern (home, members, references, the client wall), a GitLab forge, exclusive resources, and a forge that pauses instead of failing.

**Later:** slices and parallel slices, Pi, project loops, the learning loop, a sandbox.

## Open questions

- How handoffs work for slices.
- Whether stories may stack on another story's unmerged work, or always wait for it to merge (softnet chained 53 on 43 by hand, and it went wrong).
- Whether home skills, member skills and Flywheel's own skills can conflict, and which one wins. Today softnet carries a hand-copied fork of `ai-repo-template`.
- Whether the home PR should wait for every member PR, or merge when the spec is accepted (softnet's way today).
- Whether a monorepo needs members as paths inside one repo.
- Whether cross-project mining is allowed.
- Which project loops ship by default.
- Whether the standing instructions should also be visible in the first message. Today they are the system prompt (`--append-system-prompt`, used in both headless and herdr runs), which the Claude Code window does not show.
