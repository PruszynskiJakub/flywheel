---
name: code-review
description: "Review the changes on a branch since its merge-base with the base branch along two separate axes, Spec and Standards, and turn them into blocking and non-blocking findings. Use when reviewing a story branch, a PR or a change against its spec."
metadata:
  credits:
    skill: code-review
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills/blob/main/skills/engineering/code-review/SKILL.md"
---

Two-axis review of one change:

- **Spec**: does the code faithfully implement the spec?
- **Standards**: does the code conform to this repo's documented coding standards, and is it free of code smells?

Review the two axes separately so one does not pollute the other. When you can start sub-agents, run one per axis in parallel, each with a fresh context; otherwise run them one after the other with the same briefs. The run is autonomous: nobody answers questions, so decide and say what you could not check.

## Process

### 1. Pin the fixed point

The fixed point is the merge-base of HEAD with the base branch (`git merge-base HEAD origin/<base>`; the base is in `.agents/flywheel.yaml`, `main` when unsure).

The diff is `git diff --merge-base <fixed-point>` plus the untracked files (`git ls-files --others --exclude-standard`). List the commits with `git log <fixed-point>..HEAD --oneline`.

Confirm the fixed point resolves and the diff is non-empty before going further. An empty diff is itself a finding: nothing implements the spec.

### 2. The spec

The spec is `spec.md` in the story's spec folder (`.agents/specs/<issue>-<slug>/`), with its numbered user stories. Next to it: `handoffs.md` (what the builder says it did and proved), `pr.md` (the PR description) and `review.md` (earlier rounds). The builder's recorded evidence is summarised in `handoffs.md`.

### 3. The standards sources

Search the repo for every file that documents how code should be written: `AGENTS.md`, `CLAUDE.md`, `CODING_STANDARDS.md`, `CONTRIBUTING.md`, lint and format configs, and any rule files they point to.

On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation, so it is always `non-blocking`. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Earlier rounds first

From the second round on, `review.md` holds earlier findings with stable ids (`R1`, `R2`, ...). Before reading the new diff, verify each one that is still open on this HEAD and decide its status: `fixed`, `open` (say why it is still open) or `withdrawn` (say why it was wrong). If a failure came back after being fixed, say why it recurs. Then review what changed since the last reviewed commit (`git diff <last reviewed sha>..HEAD`), not only the old findings.

The first round probes the whole change.

### 5. Run both axes

**Standards brief** (include both diff commands, the commit list, the standards files from step 3 and the smell baseline pasted in full):
"Report, per file and line, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Documented-standard breaches can block; baseline smells never do. A documented repo standard overrides the baseline. Skip anything tooling enforces. Under 400 words."

**Spec brief** (include both diff commands, the commit list and the spec):
"Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong; (d) evidence for a user story that is missing or not believable, and a `pr.md` that does not match the change. Quote the spec line for each finding. Under 400 words."

Run the code or the checks when that settles a doubt. Anything you could not run or check goes on the unverified list, with why.

### 6. Turn findings into the review

Keep the axes apart: do **not** merge or re-rank findings across them (see _Why two axes_).

Each finding becomes one entry with:

- `axis`: `spec` or `standards`.
- `severity`: `blocking` only for a proven defect, a broken project rule, or missing required proof. Everything else is `non-blocking`: polish and speculation never block, and code smells are always non-blocking.
- `file` and `line`: where it is, repo-relative.
- `evidence`: what you saw (the spec line, the hunk, the command and its output).
- `consequence`: what goes wrong because of it (required for spec findings).
- `fix`: what done looks like.
- `label` (optional): a short name such as "possible Feature Envy" or the broken rule.

Give no verdict: it follows from the findings (any blocking finding open means the change goes back). List what you did not verify, and why, as `unverified`. Submit it the way the run asks.

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions → **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
