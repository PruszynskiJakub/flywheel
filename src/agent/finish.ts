import { protectedGlob } from "./guard.ts";
import type { Exec } from "../exec.ts";
import type { workspaces } from "../git/workspace.ts";
import type { Outcome } from "../kernel/fact.ts";
import { textCrossings } from "../wall.ts";
import { plainLog } from "../forge/pulls.ts";
import { type CheckRun, type Evidence, evidenceBook, homeOf, ownFiles, RUN, type RunContext, SLICES, slicesOf, specFile, workspaceOf, writeJson } from "../run/context.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CHECK_TIMEOUT = 10 * 60_000;

/** pr.md for the home repo's PR, pr-<name>.md for any other. */
export const prFile = (ctx: Pick<RunContext, "home" | "specDir">, repo: string): string => specFile(ctx, repo === ctx.home ? "pr.md" : `pr-${repo}.md`);

export const PR_SHAPE = [
	"`## Summary` with at least one fenced code block (a diagram, diff sketch or tree) that shows the change",
	"`## Evidence` with what proves it works (before and after: screenshots, logs, output, test runs)",
	"`## Merge Danger` with a `**Door:** one-way|two-way` line and a `**Blast Radius:** <scope>` line",
] as const;

/** The lines under a `## ` heading, or null when it is not there. A `## ` inside a code fence is not a heading. */
function section(text: string, title: string): string[] | null {
	let fenced = false;
	let found: string[] | null = null;
	for (const line of text.split("\n")) {
		if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
		if (!fenced && line.startsWith("## ")) {
			if (found) return found;
			if (line.trimEnd() === `## ${title}`) found = [];
		} else found?.push(line);
	}
	return found;
}

/** What pr.md's shape lacks. */
export function prProblems(text: string): string[] {
	const [summary, evidence, danger] = [section(text, "Summary"), section(text, "Evidence"), section(text, "Merge Danger")];
	const has = (lines: string[] | null, start: string): boolean => lines?.some((line) => line.trimStart().startsWith(start)) ?? false;
	return [
		...(summary && summary.filter((line) => /^\s*(```|~~~)/.test(line)).length >= 2 ? [] : [PR_SHAPE[0]]),
		...(evidence ? [] : [PR_SHAPE[1]]),
		...(has(danger, "**Door:**") && has(danger, "**Blast Radius:**") ? [] : [PR_SHAPE[2]]),
	];
}

const numbers = (stories: readonly number[]): string => stories.map((n) => `#${n}`).join(", ");
const indent = (text: string): string => text.replace(/^/gm, "     ");

function evidenceProblems(stories: readonly number[], book: ReadonlyMap<number, Evidence>): string[] {
	const having = (test: (e: Evidence) => boolean): number[] => stories.filter((n) => book.has(n) && test(book.get(n) as Evidence));
	const missing = stories.filter((n) => !book.has(n));
	const failed = having((e) => e.verdict === "fail");
	const noRepro = having((e) => e.verdict === "fail" && !e.repro);
	const noFile = having((e) => (e.verdict === "pass" || e.verdict === "fail") && e.files.length === 0);
	return [
		...(missing.length > 0 ? [`These user stories have no evidence: ${numbers(missing)}. Verify each one and record it with the \`evidence\` tool.`] : []),
		...(failed.length > 0 ? [`These stories are recorded as fail: ${numbers(failed)}. That is not ready: fix them and record them again, or finish with outcome continue, or blocked when you cannot.`] : []),
		...(noRepro.length > 0 ? [`A fail needs its exact steps as repro. Record these again: ${numbers(noRepro)}.`] : []),
		...(noFile.length > 0 ? [`A pass or fail needs a proof file. Record these again with their files: ${numbers(noFile)}.`] : []),
	];
}

/** Protected files that the work changes all the same, as a script can. The rules it is judged by must not be its own. */
export async function protectedProblems(ctx: RunContext, w: ReturnType<typeof workspaces>): Promise<string[]> {
	const out: string[] = [];
	for (const repo of ctx.repos.filter((r) => r.writable)) {
		// The spec comes from its own branch, and is brought in again before every run.
		const code = repo.name === ctx.home ? [...ownFiles(ctx.specDir), specFile(ctx, "spec.md")] : [];
		const held = (await w.changed(workspaceOf(ctx), repo.name)).filter((file) => !code.includes(file) && protectedGlob(join(repo.path, file), { worktree: repo.path, protected: ctx.protected }) !== null);
		if (held.length === 0) continue;
		out.push(`${repo.name}/ changes files that only the dev changes: ${held.join(", ")}. Put back what the base has, in ${repo.name}/, with \`git checkout origin/${repo.base} -- <file>\`, and take out a new one with \`git revert <commit>\`; then commit. If one of them has to change for this story, ask the dev.`);
	}
	return out;
}

/** Slices are reviewed before anything is built on them, so with them comes nothing else. */
async function slicesProblems(ctx: RunContext, w: ReturnType<typeof workspaces>): Promise<string[]> {
	const out: string[] = [];
	const at = `${ctx.home}/${specFile(ctx, SLICES)}/`;
	const found = slicesOf(ctx).length;
	if (found < 2) out.push(`${at} holds ${found === 0 ? "no slice" : "one slice"}. Write one markdown file per slice there and commit them. A spec that is one slice needs none: build it.`);
	for (const repo of ctx.repos.filter((r) => r.writable)) {
		const code = (await w.changed(workspaceOf(ctx), repo.name)).filter((file) => repo.name !== ctx.home || !file.startsWith(`${ctx.specDir}/`));
		if (code.length > 0) out.push(`${repo.name}/ has work in it already: ${code.slice(0, 10).join(", ")}${code.length > 10 ? `, and ${code.length - 10} more` : ""}. Slices are checked before anything is built. Go on building, and finish ready or continue.`);
	}
	return out;
}

/** Everything that keeps this run from ending with this outcome. Empty means it may. `exec` runs in the sandbox: the checks are the agent's own code. */
export async function finishProblems(ctx: RunContext, outcome: Outcome, deps: { readonly exec: Exec; readonly w: ReturnType<typeof workspaces> }): Promise<string[]> {
	const ws = workspaceOf(ctx);
	const unclean = await deps.w.unclean(ws);
	const problems = unclean.length > 0 ? [`Not everything is committed. Commit your work or remove these files (Flywheel commits handoffs.md itself):\n${unclean.slice(0, 40).map((f) => `     ${f}`).join("\n")}`] : [];
	if (outcome === "sliced") return [...problems, ...(await slicesProblems(ctx, deps.w))];
	if (outcome !== "ready" && outcome !== "ready-fast") return problems;

	const writable = ctx.repos.filter((repo) => repo.writable);
	const heads = await deps.w.heads(ws);
	const ran: CheckRun[] = [];
	mkdirSync(join(ctx.runDir, RUN.checks), { recursive: true });
	for (const repo of writable) {
		for (const [i, check] of repo.checks.entries()) {
			const from = Date.now();
			const result = await deps.exec({ argv: ["sh", "-c", check], cwd: repo.path, timeoutMs: CHECK_TIMEOUT });
			const file = join(RUN.checks, `${repo.name}-${i + 1}.log`);
			writeFileSync(join(ctx.runDir, file), `$ ${check}\n\n${plainLog(`${result.stdout}\n${result.stderr}`).trim()}\n`);
			ran.push({ repo: repo.name, check, seconds: Math.round((Date.now() - from) / 1000), file });
			if (result.code === 0) continue;
			const tail = `${result.stdout}\n${result.stderr}`.trim().split("\n").slice(-40).join("\n");
			problems.push(`A check fails in ${repo.name}/. Fix the code until it passes:\n     $ ${check}  (${result.timedOut ? "timed out" : `exit ${result.code}`})\n${indent(tail)}`);
		}
	}
	writeJson(join(ctx.runDir, RUN.checkList), ran);
	problems.push(...(await protectedProblems(ctx, deps.w)));
	problems.push(...evidenceProblems(ctx.stories.map((s) => s.number), evidenceBook(ctx)));

	const home = homeOf(ctx);
	for (const repo of writable) {
		const head = heads[repo.name];
		if (head === undefined || !(await deps.w.hasWork(ws, repo.name))) problems.push(`${repo.name}/ has no commits, and the spec says that this story changes it. Build its part. If nothing has to change there, ask the dev.`);
		else {
			const crossings = await deps.w.crossings(ws, repo.name, head);
			if (crossings.length > 0) problems.push(`${repo.name}/ would give away what must not leave this machine or the home:\n${crossings.slice(0, 20).map((line) => `     - ${line}`).join("\n")}\n     Its whole history is pushed, so taking it out in a new commit is not enough: change the commits named here (\`git commit --amend\`, or \`git reset --soft\` to the commit before them and commit again).`);
		}
		const file = prFile(ctx, repo.name);
		const at = join(home.path, file);
		const { code, stdout } = await deps.exec({ argv: ["cat", "--", at] });
		const text = code === 0 ? stdout.trim() : "";
		if (text === "") {
			problems.push(`${home.name}/${file} is missing. Write the description of the ${repo.name} PR there and commit it.${repo === home ? ` It must have:\n${PR_SHAPE.map((line) => `     - ${line}`).join("\n")}` : ""}`);
			continue;
		}
		const lacks = repo === home ? prProblems(text) : [...(/^# \S/.test(text) ? [] : ["a first line `# <title>`: the title of that PR"]), ...(repo.wall ? textCrossings(text, repo.wall).map((line) => `a text that keeps to its own repo: it ${line}`) : [])];
		if (lacks.length > 0) problems.push(`${home.name}/${file} lacks:\n${lacks.map((line) => `     - ${line}`).join("\n")}`);
	}
	return problems;
}

const cell = (text: string, max: number): string => {
	const flat = text.replace(/\s+/g, " ").replaceAll("|", "\\|").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat || "-";
};

/** The whole of handoffs.md: the state the next run starts from. The same finish always gives the same text. */
export function renderHandoff(ctx: RunContext, outcome: Outcome, summary: string, next: string): string {
	const book = evidenceBook(ctx);
	const rows = ctx.stories.map(({ number, text }) => {
		const e = book.get(number);
		return `| ${number}. ${cell(text, 80)} | ${e?.verdict ?? "none"} | ${cell(e?.proof ?? "", 200)} | ${e?.files.join(", ") || "-"} |`;
	});
	return [
		"# Handoff",
		"",
		"## Goal",
		"",
		ctx.title,
		"",
		"## Outcome",
		"",
		`\`${outcome}\``,
		"",
		"## Progress",
		"",
		summary,
		"",
		"## Next action",
		"",
		next,
		"",
		"## Traceability",
		"",
		"| Story | Verdict | Proof | Files |",
		"|---|---|---|---|",
		...rows,
		"",
		"---",
		"",
		`Written by Flywheel from run \`${ctx.run}\`.`,
		"",
	].join("\n");
}
