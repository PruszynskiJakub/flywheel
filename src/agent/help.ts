import { PR_SHAPE } from "./finish.ts";
import { SHAPE } from "./review.ts";

/** The details the prompts leave out, printed when an agent asks. A function: the modules import each other. */
const topics = (): Readonly<Record<string, string>> => ({
	evidence: `# evidence

$FLYWHEEL_BIN agent evidence --story N --verdict pass|fail|person|unverified --proof "what you did and saw" [--repro "steps"] [--file path]...

- One verdict per story (N is the story's number in the spec). Recording a story again replaces its earlier verdict. Verdicts are kept per issue, across runs.
- --proof: what you did and what you saw. Its first line is the short check shown in the handoff table, so make that line the summary.
- --repro: the exact steps; required before finish for every fail.
- --file: repeatable; every pass and fail needs at least one. Pick what shows the claim: a screenshot of the screen, the saved request and response of an API, a command's output or log. A video needs a screenshot with it: the reviewer cannot watch video.
- Each file is copied into the spec folder's evidence/ as <first 12 hex of its sha256>.<ext>; the same file is one copy for every story that uses it. The command prints the path: commit that file, and link that path from pr.md.
`,
	finish: `# finish

$FLYWHEEL_BIN agent finish --outcome ready|ready-fast|sliced|continue|blocked|too-big|nothing-to-do --summary "..." --next "..."

- ready: every story is done and proven. ready-fast: the same, for a small change your tests and proof fully show; it skips review, and code honours it only on a first pass (no review yet, nothing pushed, no repair), otherwise it is reviewed. nothing-to-do: the spec is already true or nothing needs to change; the issue stops with your summary. continue: the work is on track but not done; a fresh builder run carries on from your branch and handoff (a few times per issue, then the issue stops as too big). blocked: a person must act before anyone can go on. too-big: the spec must be sliced before it can be built.
- sliced: the spec has several parts, and you cut it into slices instead of building it. Needs at least two markdown files in slices/, next to spec.md, and no other change in any repo. A reviewer checks them, and a fresh run builds from them.
- Every outcome needs a clean git tree. Flywheel writes and commits handoffs.md itself.
- ready also needs: every repo check passes (the list is in the first message), every story has a verdict and none is a fail, every pass has a proof file, no protected file is changed, no commit holds a secret, and pr.md is committed with the shape \`$FLYWHEEL_BIN agent help pr\` prints.
- --summary is what the reviewer and the next builder read first: what changed, what is proven, what is not, and any risk. --next is the one next action for whoever continues.
- When finish refuses, it lists every problem; fix them and call it again. Once it is accepted, stop.
`,
	pr: `# pr.md

pr.md sits next to spec.md and becomes the pull request body as written. It must have:
${PR_SHAPE.map((line) => `- ${line}`).join("\n")}

- Link evidence files by their path in the repo, e.g. \`![after](evidence/1a2b3c4d5e6f.png)\` for an image or \`[output](evidence/0f9e8d7c6b5a.txt)\` for a log. Flywheel turns image paths into links that display on GitHub.
- Flywheel adds the line that closes the issue; do not add it yourself.
- When the story changes other repos, each has its own pr-<repo>.md next to pr.md; its first \`# \` line is that PR's title. It is read by people who know only that repo: say what changes there and what proves it, in that repo's terms. It must not name the home repo, its issue or an .agents/ path, and cannot link the proof files, which are in the home. Flywheel adds the links to the other PRs.
- Say what was not proven, and why.
- Commit it before finish.
`,
	review: `# review

$FLYWHEEL_BIN agent review < review.json   (or a heredoc)

Send one JSON object on stdin, shaped like this:
${SHAPE}

- statuses: every finding that was open before this round gets one, keeping its id. open and withdrawn need a why.
- findings: new problems only. axis is spec or standards; severity is blocking or non-blocking; file starts with its repo's folder, such as home/src/x.ts; line is a positive integer or null; label is optional. A spec finding needs a consequence.
- unverified: what a careful reviewer would check and you did not, with why.
- You give no verdict: Flywheel decides it from the findings. Submit once; the head of every repo is read when you submit, so your review is tied to those commits. Then stop.
`,
	repair: `# repair

Code starts a repair run when a PR cannot merge as it is: it conflicts with the base branch, it is behind it, or CI failed on its head. No person asked for it.

- Code has already merged origin/<base> into the branch. A clean merge is committed; a conflicted one is left in progress, with the conflicted files listed in the first message.
- Resolve each conflict so both sides keep working. Generated files (migrations, their snapshots and journal, lockfiles) are not merged by hand: keep the base's, then generate this branch's on top with the repo's own tool.
- When CI failed, the log of each failed check is in $FLYWHEEL_RUN_DIR/ci/, up to its error. Read it before you try to reproduce anything.
- Prove again only the stories the merge or your fix can affect. Earlier verdicts stand; leave them.
- Leave open review findings alone: they are outside the repair.
- Finish ready. Review, push and CI then run again on the same PR.
`,
});

export function helpText(topic: string | undefined): string {
	const all = topics();
	return (topic === undefined ? undefined : all[topic]) ?? `Topics: ${Object.keys(all).join(", ")}. Run: $FLYWHEEL_BIN agent help <topic>`;
}
