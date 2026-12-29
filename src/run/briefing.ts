/**
 * The system prompt is one file per role. The first message passes material by reference: who the agent
 * is, what to read, the situation as code knows it, the history, the run's facts, and last what to do now.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prFile } from "../agent/finish.ts";
import { earlierRounds, type Finding, openAfter } from "../agent/review.ts";
import type { Cause, Limits, RepoName, Role } from "../kernel/fact.ts";
import { isMerged, onlySliced, pushedTo, type Run, type Story } from "../kernel/story.ts";
import type { Executor } from "./claude.ts";
import { type CheckRun, evidenceBook, homeOf, RUN, type RunContext, scratchOf, short, showHeads, SLICES, slicesOf, specFile } from "./context.ts";

/** A comment that asks for nothing by its form. */
export interface Remark {
	readonly by: string;
	readonly url: string;
	readonly text: string;
}

export interface BriefingInput {
	readonly ctx: RunContext;
	readonly cause: Cause;
	/** As it was when this run was decided. This run is its last. */
	readonly story: Story;
	readonly heads: Readonly<Record<RepoName, string>>;
	/** Per repo whose base code merged for a repair: the files left in conflict. */
	readonly merges: Readonly<Record<RepoName, readonly string[]>>;
	/** Per repo with commits that others pushed to the branch, and that code has merged: the files left in conflict. */
	readonly theirs: Readonly<Record<RepoName, readonly string[]>>;
	/** What people wrote since the last run in this role began. */
	readonly remarks: readonly Remark[];
	/** Logs of failed CI checks, as paths in the run's folder. */
	readonly logs: readonly string[];
	/** Checks that Flywheel itself has seen pass on this code. */
	readonly passed: readonly CheckRun[];
	/** Rule files of the repos, as `<repo>/<path>`. Their text from the base is in the run's folder. */
	readonly rules: readonly string[];
	/** Whether the issue is in the run's folder. */
	readonly issue: boolean;
	readonly harness: Executor["harness"];
	/** What this run can choose from: what to call each by, and what it says of itself. */
	readonly skills: readonly { readonly name: string; readonly about: string }[];
	/** In which people merge the PRs of the repos other than the home. */
	readonly order: readonly RepoName[];
	readonly ports: { readonly from: number; readonly to: number };
}

const MAX_BYTES = 100_000;

const prompt = (name: string): string => readFileSync(new URL(`../../prompts/${name}.md`, import.meta.url), "utf8").trim();
export const systemPrompt = (role: Role): string => prompt(role);

const code = (text: string): string => `\`${text}\``;
const count = (n: number, one: string): string => `${n} ${one.replace(/\(s\)$/, n === 1 ? "" : "s").replace(/y$/, n === 1 ? "y" : "ies")}`;

const ROLE: Readonly<Record<Role, string>> = {
	builder:
		"You are the builder. You make the spec's user stories true in the app, prove each one the way its user would see it, and hand over a branch that the reviewer and the dev can trust without redoing your work. Code runs everything around you: the review, the push, the PR and CI. Your system prompt says what done means and how to work; this message is this run's material.",
	reviewer:
		"You are the reviewer. You check the builder's change against the spec and against the repo's standards, verify its proof instead of trusting it, and report what you find; you change nothing. Code turns your findings into the verdict. Your system prompt says how to judge and how to submit; this message is this review's material.",
};

const inHome = (ctx: RunContext, file: string): string => `${ctx.home}/${specFile(ctx, file)}`;
const exists = (ctx: RunContext, file: string): boolean => existsSync(join(homeOf(ctx).path, specFile(ctx, file)));
const refs = (findings: readonly Finding[]): string => findings.map((f) => `${f.id} (${f.blocking ? "blocking" : "non-blocking"}, ${code(f.line === null ? f.file : `${f.file}:${f.line}`)})`).join(", ");

const isWish = ({ wishes }: RunContext, { id }: Finding): boolean => wishes.some((wish) => wish.id === id);

function task({ ctx, rules, story, issue: hasIssue }: BriefingInput): string[] {
	const { issue } = ctx;
	return [
		"# Task",
		"",
		ctx.title,
		"",
		"Read these first (paths are from the story folder):",
		"",
		...(issue ? [`- The issue: ${issue.url}. ${hasIssue ? `It is in ${code(`$FLYWHEEL_RUN_DIR/${RUN.issue}`)} with its comments, as it is now.` : "GitHub could not be asked for it just now: the spec has the whole scope."}`] : ["- There is no GitHub issue for this one: the spec is all there is."]),
		`- The spec, the whole scope: ${code(inHome(ctx, "spec.md"))} (${count(ctx.stories.length, "user story")})`,
		...(slicesOf(ctx).length > 0 ? [`- ${ctx.ofSlices ? "The slices, which this review is about" : onlySliced(story) ? "The slices the spec is cut into" : "The slices the spec is built by"}: ${code(`${inHome(ctx, SLICES)}/`)} (${slicesOf(ctx).map((name) => code(name)).join(", ")}). They say how the work is cut; what is asked for is in the spec.`] : []),
		...(rules.length > 0 ? [`- ${ctx.repos.length > 1 ? "Each repo's rules, for work in that repo" : "The repo's rules"}: ${rules.map((at) => code(`$FLYWHEEL_RUN_DIR/${RUN.rules}/${at}`)).join(", ")}, as they are on the base branch. Paths in them are relative to the repo. Where they disagree with your system prompt, the system prompt holds.`] : []),
	];
}

/** All of them, as their folder has them: which one fits is for the agent to see. Agents who were only told that there are skills did not look. */
function skillsOf({ ctx, skills, harness }: BriefingInput): string[] {
	if (skills.length === 0) return [];
	return [
		"# Skills",
		"",
		`The dev has written down how they want work done. When you come to work that one of these is about, ${harness === "pi" ? "read its file with the `read` tool" : "load it with the Skill tool"} before you start on that work, not after. Choose by the situation you are in, and choose again when it changes. Leave out the ones that are about something else.${harness === "pi" ? " Files that a skill names are in its folder. Where it wants subagents, do their work yourself, one after the other." : ""}`,
		"",
		...skills.map(({ name, about }) => `- ${code(name)}: ${about}`),
		"",
		"They were written for work with a person at hand, and nobody is here:",
		"",
		`- Where a skill says to ask, show or wait for the user, take the way you would recommend, say so in ${ctx.role === "builder" ? "your summary" : "your review"}, and carry on.${ctx.role === "builder" ? " The `ask` tool stays for what your system prompt says to ask." : ""}`,
		"- What a skill needs a yes for, you do not have a yes for.",
		"- What you hand over, in which form and through which tool, stays as your system prompt says. A skill may add to it.",
		`- There is no issue tracker to write to, and no PR to open. What a skill would put there, and its notes and plans, go under ${code("$FLYWHEEL_SCRATCH")}, never into a repo. Where it wants a git worktree, make a clone there instead.${ctx.role === "builder" ? " Your work counts once it is on the story's branch. Name in the handoff, by its full path, what the next run should read." : ""}`,
		...(ctx.role === "builder" ? [`- Slices are the exception: they are part of the story. They go into ${code(`${inHome(ctx, SLICES)}/`)}, one markdown file each, and are committed.`] : []),
	];
}

/** It died before it did anything: nothing to tell of it. */
const isEarly = (run: Run): boolean => run.end?.how === "lost" && run.end.early === true;

function whyThisRun({ cause, story }: BriefingInput): string {
	const before = story.runs.slice(0, -1).findLast((run) => !isEarly(run))?.end;
	const lost = before?.how === "lost" ? ` The run before this one was lost (${before.why}), so this one takes its place; it may have left uncommitted work.` : "";
	switch (cause.why) {
		case "first":
			return `First attempt.${lost}`;
		case "continue":
			return `The last builder handed over unfinished work.${lost}`;
		case "review":
			return `${cause.slices ? "The builder cut the spec into slices. Nothing is built yet" : "The builder says the work is ready"}.${lost}`;
		case "slices":
			return `The slices are reviewed and approved.${lost}`;
		case "findings":
			return `The review ${cause.slices ? "of the slices " : ""}left ${cause.ids.join(", ")} open and blocking.${lost}`;
		case "repair":
			return `The PR cannot merge as it is: ${cause.repairs.map((r) => `${r.repo}: ${r.blocker === "checks" ? "CI failed" : r.blocker}`).join("; ")}.${lost}`;
		case "resumed":
			return `The story was stopped, and the dev said to go on.${lost}`;
		case "respec":
			return `The dev changed the spec after work had begun, and said to go on.${lost}`;
		case "pushed":
			return `The dev pushed commits to the branch (${cause.repos.join(", ")}), and said to go on.${lost}`;
		case "wish":
			return `The dev asked for changes: ${cause.ids.join(", ")}.${lost}`;
	}
}

const REMARK_MAX = 1500;
function remarked(remarks: readonly Remark[]): string[] {
	if (remarks.length === 0) return [];
	const flat = (text: string): string => (text.length > REMARK_MAX ? `${text.slice(0, REMARK_MAX)}… (cut)` : text).replace(/\n/g, "\n    ");
	return ["- New comments that no run in your role has seen. They are not marked as requests, so they change nothing in the spec by themselves. Use what helps, and when one contradicts the spec, say so in what you hand over:", ...remarks.slice(-20).map(({ by, url, text }) => `  - ${by} (${url}): ${flat(text)}`)];
}

/** The last round on the same thing as this one: a review of slices says nothing of the code. */
const lastRoundLike = (ctx: RunContext) => earlierRounds(ctx).findLast((round) => round.ofSlices === ctx.ofSlices);

function situation(input: BriefingInput): string[] {
	const { ctx, cause, merges, story } = input;
	const open = openAfter(earlierRounds(ctx), ctx.wishes);
	const book = [...evidenceBook(ctx).values()];
	const out = [`# This ${ctx.role === "builder" ? "attempt" : "review"}`, "", `Why this run: ${whyThisRun(input)}`, ""];
	if (cause.why === "repair") {
		for (const { repo, failing } of cause.repairs) {
			const base = ctx.repos.find((r) => r.name === repo)?.base;
			const conflicts = merges[repo] ?? [];
			out.push(`- ${code(`${repo}/`)}: code merged ${code(`origin/${base}`)} into the branch. ${conflicts.length === 0 ? "It merged cleanly and is committed." : `The merge is not committed; these files are in conflict: ${conflicts.map(code).join(", ")}.`}`);
			const logs = input.logs.filter((path) => path.startsWith(`${RUN.ci}/${repo}/`));
			if (failing.length > 0) out.push(`- Failing checks on the ${repo} PR: ${failing.join(", ")}.${logs.length > 0 ? ` What CI printed, each up to its error: ${logs.map((path) => code(`$FLYWHEEL_RUN_DIR/${path}`)).join(", ")}.` : ""}`);
		}
	}
	if (cause.why === "pushed") {
		for (const repo of cause.repos) {
			const ours = pushedTo(story, repo);
			if (ours) out.push(`- The dev's own commits in ${code(`${repo}/`)}: ${code(`git log -p ${short(ours)}..origin/${ctx.branch}`)}`);
		}
	}
	for (const [repo, conflicts] of Object.entries(input.theirs)) {
		out.push(`- ${code(`${repo}/`)}: the dev pushed commits of their own to the branch, and code merged them in. They are part of the work: keep them. ${conflicts.length === 0 ? "They merged cleanly." : `The merge is not committed; these files are in conflict: ${conflicts.map(code).join(", ")}.`}`);
	}
	if (exists(ctx, "handoffs.md")) out.push(`- The last builder's handoff: ${code(inHome(ctx, "handoffs.md"))}`);
	const asked = open.filter((f) => isWish(ctx, f));
	const found = open.filter((f) => !isWish(ctx, f));
	if (found.length > 0) out.push(`- Open findings, in ${code(inHome(ctx, "review.md"))}: ${refs(found)}`);
	if (asked.length > 0) out.push("- The dev has seen the work and asks for this. It counts as part of the spec, and where the two disagree, this is newer:", ...asked.map((f) => `  - ${f.id}: ${f.evidence.replace(/\n/g, "\n    ")}`));
	out.push(...remarked(input.remarks));
	if (ctx.role === "reviewer") {
		if (!ctx.ofSlices) out.push("- The builder's full proof per story: `$FLYWHEEL_RUN_DIR/proof.json`");
		if (input.passed.length > 0)
			out.push(
				"- Flywheel ran these checks itself when the builder finished, on this very code (only `handoffs.md` was added since), and they passed:",
				...input.passed.map(({ repo, check, seconds, file }) => `  - ${ctx.repos.length > 1 ? `in ${code(`${repo}/`)}, ` : ""}${code(check)}: ${seconds} s, output in ${code(`$FLYWHEEL_RUN_DIR/${file}`)}`),
				"  Read the output instead of running them all again: a second full run finds little, and slows down everything else on this machine. Run what you have a reason to doubt.",
			);
		const last = lastRoundLike(ctx);
		for (const [repo, sha] of Object.entries(last?.revision.heads ?? {})) {
			if (input.heads[repo] !== undefined && input.heads[repo] !== sha) out.push(`- ${code(`${repo}/`)} changed since the last round: ${code(`git -C ${repo} diff ${short(sha)} HEAD`)}`);
		}
	} else if (book.length > 0) out.push(`- Verdicts recorded so far: ${book.map((e) => `story ${e.story} ${e.verdict}`).join(", ")}`);
	const answered = story.runs.filter((run) => run.answer !== null);
	for (const run of answered) if (run.end?.how === "asked") out.push(`- The dev answered an earlier question. Q: ${run.end.question} A: ${run.answer}`);
	return out;
}

/** One line on how each earlier run ended. */
function line(run: Run): string {
	const end = run.end;
	if (!end) return `- ${run.id}: still running`;
	switch (end.how) {
		case "finished":
			return `- ${run.id}: finished ${code(end.outcome)}`;
		case "asked":
			return `- ${run.id}: asked the dev a question`;
		case "lost":
			return `- ${run.id}: lost (${end.why.split("\n")[0]})`;
		case "reviewed": {
			const blocking = end.open.filter((f) => f.blocking).map((f) => f.id);
			return `- ${run.id}: ${blocking.length > 0 ? `asked for changes (blocking: ${blocking.join(", ")})` : "approved"}`;
		}
	}
}

function history({ ctx, story }: BriefingInput): string[] {
	const earlier = story.runs.slice(0, -1).filter((run) => !isEarly(run));
	if (earlier.length === 0) return [];
	const sentBack = earlier.filter((run) => run.end?.how === "reviewed" && run.end.open.some((f) => f.blocking)).length;
	return ["# History", "", ...earlier.slice(-10).map(line), ...(sentBack >= 2 ? ["", prompt(`reconsider-${ctx.role}`)] : [])];
}

function facts({ ctx, heads, ports, story, order, harness }: BriefingInput): string[] {
	const minutes = Math.round((ctx.deadline - ctx.startedAt) / 60_000);
	const out = ["# Run", "", `- The story folder is ${code(ctx.dir)}. Each folder in it is a git repo of its own; you start in ${code(`${ctx.home}/`)}.`];
	for (const repo of ctx.repos) {
		const head = heads[repo.name];
		out.push(
			repo.writable
				? `  - ${code(`${repo.name}/`)}: branch ${code(ctx.branch)} from ${code(`origin/${repo.base}`)}${head ? `, HEAD ${code(short(head))}` : ""}.${repo.checks.length > 0 ? ` Checks${ctx.role === "builder" ? " that `finish` runs" : ""}: ${repo.checks.map(code).join(", ")}.` : ""}`
				: `  - ${code(`${repo.name}/`)}: read only, at ${code(`origin/${repo.base}`)}${isMerged(story, repo.name) ? ", which holds this story's work: its PR has merged" : ""}. Change nothing in it.`,
		);
	}
	if (order.length > 1) out.push(`- The PRs are merged in this order: ${order.map((name) => code(`${name}/`)).join(", ")}. Each repo has to keep working when only the ones before it have merged.`);
	out.push(...walled(ctx));
	if (ctx.role === "builder") {
		const files = ctx.repos.filter((r) => r.writable).map((r) => code(`${ctx.home}/${prFile(ctx, r.name)}`));
		out.push(`- PR descriptions to write and commit: ${files.join(", ")}. Commit in each repo you change.${ctx.repos.some((r) => r.writable && r.wall) ? " The first `# ` line of a `pr-<repo>.md` is that PR's title." : ""}`);
	} else out.push(`- Start every finding's file with its repo's folder, such as ${code(`${ctx.home}/src/x.ts`)}.`);
	out.push(`- Scratch folder${ctx.role === "reviewer" ? ", the only place you may write" : ", for files that belong to no repo"}: ${code("$FLYWHEEL_SCRATCH")} (${code(scratchOf(ctx))}). What Flywheel gives you is in ${code("$FLYWHEEL_RUN_DIR")} (${code(ctx.runDir)}), to be read only.`);
	if (ctx.box) {
		out.push(
			`- Your commands run in a sandbox. They can write the ${ctx.role === "builder" ? "repos you change and the" : "ignored files of the repos, such as build output, and the"} scratch folder; most of this machine is not there for them, such as the dev's home folder and logins. ${code("$HOME")} is a folder of this story's own. When a refusal is in your way, do not look for a way around it${ctx.role === "builder" ? ": ask" : ", and say what you could not check"}.`,
			`- Temporary files go in ${code("$TMPDIR")}, ${process.platform === "darwin" ? "not in `/tmp`" : `which your other tools know as ${code(ctx.box.tmp)}`}. Whatever a command starts with ${code("&")} may end with it: ${harness === "pi" ? "start a server, use it and stop it in one command" : `start servers as a command in the background, and stop them the same way, not with ${code("kill")}`}.`,
		);
	}
	out.push(
		`- You have ${minutes} minutes, until ${new Date(ctx.deadline).toISOString().slice(11, 16)} UTC; then the process is stopped. So is a run in which no tool starts or finishes for ${ctx.stallMinutes} minutes: ${harness === "pi" ? "split long commands, and give them a `timeout`" : "run long commands in the background and check on them"}.`,
		`- Ports for anything you start: ${ports.from} to ${ports.to}.`,
	);
	out.push(budget(ctx.role, story, story.limits));
	return out;
}

/** What the repos behind the client wall must not learn. */
function walled({ repos, role, home, specDir }: RunContext): string[] {
	const behind = repos.filter((repo) => repo.writable && repo.wall);
	const wall = behind[0]?.wall;
	if (!wall) return [];
	const names = behind.map((repo) => code(`${repo.name}/`)).join(", ");
	return [
		`- ${names} may belong to people who must not learn where this work comes from. Nothing that ends up there may name ${code(wall.slug)}, its issue ${code(`#${wall.issue}`)} or a ${code(".agents/")} path: no code, no file, no commit message, and no ${code(`${home}/${specDir}/pr-<repo>.md`)}. Those texts speak of that repo in its own terms, and describe the proof instead of linking files of ${code(`${home}/`)}. ${role === "builder" ? "`finish` checks it." : "Code looks for the names; look for what it cannot see, such as a text that only makes sense to someone who knows the spec."}`,
	];
}

function budget(role: Role, story: Story, limits: Limits): string {
	const counted = story.runs.filter((run) => run.startedAt >= story.resumedAt);
	if (role === "reviewer") return `- Review round ${counted.filter((run) => run.end?.how === "reviewed").length + 1} of at most ${limits.reviewRounds}. Another round is not guaranteed.`;
	const retries = limits.retries - counted.filter((run) => run.retry && !isEarly(run)).length;
	const continues = limits.continues - counted.filter((run) => run.end?.how === "finished" && run.end.outcome === "continue").length;
	return `- Left for this story: ${retries} of ${limits.retries} retries, ${continues} of ${limits.continues} continues. Another run is not guaranteed: leave the branch and the handoff so that anyone can carry on.`;
}

function now(input: BriefingInput): string[] {
	const { ctx, cause, merges } = input;
	const rounds = earlierRounds(ctx);
	if (ctx.role === "reviewer") {
		const open = openAfter(rounds, ctx.wishes);
		const last = lastRoundLike(ctx);
		return [
			...(open.length > 0 ? [`Give ${open.map((f) => f.id).join(", ")} a status on this commit.${open.some((f) => isWish(ctx, f)) ? " One that starts with D is what the dev asked for: it is `fixed` once you have seen that it is done." : ""}`] : []),
			ctx.ofSlices
				? `${last ? "Review the slices again, with what changed since" : "Review the slices, not code: there is none yet. Your system prompt says what to look for"}${last ? ` ${showHeads(last.revision)}` : ""}.`
				: last
				? `Review what changed since round ${rounds.findIndex((round) => round.run === last.run) + 1} (${showHeads(last.revision)}) and what it could break. Where that is a merge of the base, check that both sides still work. Check that \`pr.md\` still matches the code.`
				: "Review the whole change on both axes: every story against the spec and its proof, the repo's checks, the repo's rules. Check the riskiest stories yourself in the running app.",
			"Submit once and stop.",
		].map((step, i) => `${i + 1}. ${step}`);
	}
	switch (cause.why) {
		case "repair": {
			const conflicted = Object.values(merges).some((files) => files.length > 0);
			return [
				`Make ${cause.repairs.length > 1 ? "these PRs" : "the PR"} mergeable, and change nothing else. ${code("help")} with topic ${code("repair")} says how a repair works.`,
				"",
				conflicted
					? "1. Resolve each conflict so that both sides keep working, and commit the merge. Regenerate generated files instead of merging them by hand."
					: `1. ${input.logs.length > 0 ? "Read the end of each CI log first: it says what failed, and where. Then reproduce" : "Reproduce"} each failure on the merged result before you change anything, and fix its cause.${input.logs.length > 0 ? " If it does not fail here, the log is your evidence: CI is slower than this machine, and has other versions." : ""}`,
				"2. Make the checks pass.",
				"3. Prove again the stories the merge or your fix can affect. The other verdicts stand.",
				"4. Keep `pr.md` true, and finish `ready`, saying what you resolved and how.",
				"",
				"If a conflict needs a product decision, ask instead of choosing.",
			];
		}
		case "slices":
			return [
				"Build the spec from its slices, in the order their blocking edges allow. Prove each user story in the running app, write `pr.md` and finish.",
				"",
				"The slices were checked, and they are not law: when the code shows that one is cut wrong, change it and say so in your summary. If you give slices to subagents, have at most two at work at a time: other agents share this machine. An independent reviewer checks the whole after you.",
			];
		case "findings":
			if (cause.slices) return ["Read the blocking findings in `review.md` first. Mend the slices, or, if you are sure a finding is wrong, leave them and say why in your summary. Build nothing yet. Commit and finish `sliced`."];
			return ["Read the blocking findings in `review.md` first. Fix each one, or, if you are sure one is wrong, leave the code and say why in your summary. Non-blocking findings are your call.", "Then prove again the stories your fixes touch, keep `pr.md` true, and finish `ready`."];
		case "pushed":
			return [
				"1. If the merge left conflicts, resolve them so that the dev's change holds, and commit the merge.",
				`2. Read the dev's commits. Bring the rest of the work in line with them: tests, texts, \`pr.md\`. Change nothing else, and do not undo theirs. When one of them breaks the spec, ask.`,
				"3. Make the checks pass, prove again the stories their commits touch, and finish `ready`.",
			];
		case "wish":
			if (onlySliced(input.story)) return ["Nothing is built yet, only cut into slices. Change the slices so that they cover what the dev asks for above, commit, and finish `sliced`. When you cannot tell what is meant, ask."];
			return ["Do what the dev asks for above, and nothing else. When you cannot tell what is meant, or it cannot be done, ask.", "Then prove again the stories your changes touch, keep `pr.md` true, and finish `ready`."];
		case "respec":
			if (onlySliced(input.story)) return ["Read the spec again: it is not the one that was sliced. Nothing is built yet. Change the slices to match, or take them out and build when it has become small. Finish `sliced`, or `ready`."];
			return ["Read the spec again: it is not the one that was built. Compare it with the code, build what is new or different, and take out what it no longer asks for. No proof given for the old spec counts, so prove every story again. Rewrite `pr.md` to match, and finish."];
		case "first":
			return input.story.runs.slice(0, -1).some((run) => !isEarly(run))
				? ["Look at what the lost run left (`git status`, `git log`), keep what is good, build the rest of the spec, prove each story, write `pr.md` and finish."]
				: slicesOf(ctx).length > 0
				? ["Nothing has been built yet. The dev has cut the spec into slices: build it from them, in the order their blocking edges allow. Prove each user story in the running app, write `pr.md` and finish."]
				: [
						`Nothing has been built yet. The spec has ${count(ctx.stories.length, "user story")}.`,
						"",
						"1. Read the spec and the code it touches, then judge its size: does it have several parts that could be built and checked on their own?",
						`2. If it does, build nothing. Cut it into slices in ${code(`${inHome(ctx, SLICES)}/`)}, commit them and finish ${code("sliced")}. A reviewer checks them, and a fresh run builds from them.`,
						"3. If it does not, build it, prove each story in the running app, write `pr.md` and finish.",
						"",
						"Either way, begin your summary with one line on how you judged the size, and why.",
					];
		default:
			return ["Read the handoff first and start from its next action; do not redo what it proved. Build what is left of the spec, prove each story that has no believable verdict yet, keep `pr.md` true, and finish."];
	}
}

export function firstMessage(input: BriefingInput): string {
	const parts = [["# Role", "", ROLE[input.ctx.role]], task(input), skillsOf(input), situation(input), history(input), facts(input), ["# Now", "", ...now(input)]];
	const message = `${parts.filter((part) => part.length > 0).map((part) => part.join("\n")).join("\n\n")}\n`;
	if (Buffer.byteLength(message) > MAX_BYTES) throw new Error(`the briefing is over ${MAX_BYTES} bytes`);
	return message;
}

/** All that a resumed session is told. */
export const answerMessage = (question: string, answer: string, remarks: readonly Remark[] = []): string => `The dev answered your question.\n\nQ: ${question}\n\nA: ${answer}\n\n${remarks.length > 0 ? `${remarked(remarks).join("\n")}\n\n` : ""}Carry on from where you stopped, with this answer. This is a new run with its own time limit.\n`;

/** All that a session is told that stopped without saying how it went. */
export const remindMessage = (role: Role): string =>
	`You stopped without telling how it went, so nothing you did counts yet. ${role === "builder" ? "If the work is done, call the `finish` tool. If something is left, do it first. When you need the dev, use `ask`; what you only write in a message reaches nobody." : "Submit your review with the `review` tool; what you only write in a message reaches nobody."} This is a new run with its own time limit, and there is no second reminder.\n`;

/** What a reviewer gets as proof.json. */
export const proofOf = (ctx: RunContext): string => `${JSON.stringify([...evidenceBook(ctx).values()], null, "\t")}\n`;
export const PROOF_FILE = "proof.json" satisfies Exclude<string, (typeof RUN)[keyof typeof RUN]>;
