/**
 * `flywheel agent <command>`: the agent's only way to talk to Flywheel. Commands check, write files in
 * the run's folder and commit the files only code writes. When a run's last command is accepted, its
 * end is complete on disk; the watch only reads it.
 */
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Exec } from "../exec.ts";
import { ownSecrets, secretsIn } from "../secrets.ts";
import type { Git } from "../git/git.ts";
import { workspaces } from "../git/workspace.ts";
import type { Outcome, Revision, RunEnd } from "../kernel/fact.ts";
import { type Evidence, homeOf, readContext, RUN, type RunContext, showHeads, specFile, type Verdict, workspaceOf, writeJson } from "../run/context.ts";
import { finishProblems, renderHandoff } from "./finish.ts";
import { helpText } from "./help.ts";
import { earlierRounds, openAfter, parseSubmission, renderReview, SHAPE, toKernel, toRound } from "./review.ts";

export interface CommandDeps {
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly cwd: string;
	readonly exec: Exec;
	readonly git: Git;
	readonly stdin: () => Promise<string>;
}

/** 0 accepted, 2 refused with the reason in `text`. */
export interface Reply {
	readonly code: 0 | 2;
	readonly text: string;
}

export const USAGE = `Usage: $FLYWHEEL_BIN agent <command> [flags]

  evidence --story N --verdict pass|fail|person|unverified --proof "what you did and saw"
           [--repro "steps"] [--file path]...                             (builder)
  ask      --question "..."                                               (builder; then stop)
  finish   --outcome ready|ready-fast|sliced|continue|blocked|too-big|nothing-to-do
           --summary "..." --next "..."                                   (builder; ends the run)
  review   < JSON on stdin                                                (reviewer; ends the run)
  friction --note "..."                                                   (both)
  help     [evidence|finish|pr|review|repair]
`;

const VERDICTS: readonly string[] = ["pass", "fail", "person", "unverified"] satisfies Verdict[];
const OUTCOMES: readonly string[] = ["ready", "ready-fast", "sliced", "continue", "blocked", "too-big", "nothing-to-do"] satisfies Outcome[];
const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;
const VIDEO = /\.(mp4|mov|webm|mkv|avi|m4v)$/i;

class Refusal extends Error {}
const refuse = (command: string, problems: readonly string[], after = USAGE): never => {
	throw new Refusal(`${command} refused.\n\n${problems.map((p, i) => `${i + 1}. ${p}`).join("\n\n")}\n\n${after}`);
};

const LEAVE_OUT = "It would end up on GitHub. Take the secret out, or show the proof without it, and call this again.";

type Flags = Readonly<Record<string, readonly string[]>>;

function flagsOf(command: string, args: readonly string[], names: readonly string[]): Flags {
	try {
		const { values } = parseArgs({ args: [...args], strict: true, allowPositionals: false, options: Object.fromEntries(names.map((name) => [name, { type: "string" as const, multiple: true }])) });
		return values as Flags;
	} catch (error) {
		return refuse(command, [error instanceof Error ? error.message : String(error)]);
	}
}
const one = (flags: Flags, name: string): string => flags[name]?.at(-1)?.trim() ?? "";

/** Keeps a proof file in the spec folder under a name made from its content, so that stories can share it. */
function keep(ctx: RunContext, from: string): string {
	const home = homeOf(ctx).path;
	const dir = join(home, specFile(ctx, "evidence"));
	const hash = createHash("sha256").update(readFileSync(from)).digest("hex").slice(0, 12);
	const to = join(dir, `${hash}${extname(from).toLowerCase()}`);
	if (from !== to) {
		mkdirSync(dir, { recursive: true });
		// A file the agent put straight into evidence/ is moved, so it does not stay there under two names.
		const already = existsSync(to);
		if (dirname(from) !== dir) already || copyFileSync(from, to);
		else if (already) rmSync(from);
		else renameSync(from, to);
	}
	return relative(home, to);
}

function evidence(ctx: RunContext, args: readonly string[], cwd: string, own: readonly string[]): string {
	const flags = flagsOf("evidence", args, ["story", "verdict", "proof", "repro", "file"]);
	const story = Number(one(flags, "story"));
	const verdict = one(flags, "verdict");
	const proof = one(flags, "proof");
	const files = (flags.file ?? []).map((file) => {
		if (isAbsolute(file)) return file;
		// Agents move between the story folder and its repos; take the file from wherever it is.
		return [cwd, homeOf(ctx).path, ctx.dir].map((base) => resolve(base, file)).find(existsSync) ?? resolve(cwd, file);
	});
	const problems = [
		...(ctx.stories.some((s) => s.number === story) ? [] : [`--story must be one of ${ctx.stories.map((s) => s.number).join(", ")}`]),
		...(VERDICTS.includes(verdict) ? [] : [`--verdict must be one of ${VERDICTS.join(", ")}`]),
		...(proof ? [] : ["--proof is required: what you did and what you saw"]),
		...files.filter((file) => !existsSync(file)).map((file) => `there is no file ${file}`),
		...(files.some((f) => VIDEO.test(f)) && !files.some((f) => IMAGE.test(f)) ? ["a video needs a screenshot with it: the reviewer cannot watch video"] : []),
	];
	if (problems.length > 0) refuse("evidence", problems);
	// Before it is committed: taking a secret out of the history is a lot more work.
	const holds = [["--proof", proof], ["--repro", one(flags, "repro")], ...files.map((file) => [file, readFileSync(file, "utf8")])].flatMap(([where = "", text = ""]) => secretsIn(text, own).map((kind) => `${where} holds ${kind}`));
	if (holds.length > 0) refuse("evidence", holds, LEAVE_OUT);
	const kept = [...new Set(files.map((file) => keep(ctx, file)))];
	const record: Evidence = { spec: ctx.spec, story, verdict: verdict as Verdict, proof, repro: one(flags, "repro") || null, files: kept };
	appendFileSync(join(ctx.runDir, RUN.evidence), `${JSON.stringify(record)}\n`);
	return `recorded: story ${story} ${verdict}.${kept.length > 0 ? `\nKept in ${ctx.home}/ as ${kept.join(", ")}. Commit it there; the PR links it from the branch.` : ""}`;
}

const end = (ctx: RunContext, how: RunEnd): void => writeJson(join(ctx.runDir, RUN.end), how);

export async function agentCommand(argv: readonly string[], deps: CommandDeps): Promise<Reply> {
	const [command = "", ...args] = argv;
	try {
		if (command === "help") return { code: 0, text: helpText(args[0]) };
		const role = ({ evidence: "builder", ask: "builder", finish: "builder", review: "reviewer", friction: null } as const)[command as "evidence"];
		if (role === undefined) return { code: 2, text: `unknown command "${command}".\n\n${USAGE}` };
		const ctx = readContext(deps.env);
		if (!ctx) return { code: 2, text: "This is not a run that Flywheel started: its run folder is not set or cannot be read." };
		if (role !== null && role !== ctx.role) return { code: 2, text: `${command} is for the ${role}. You are the ${ctx.role}.` };
		if (command !== "friction" && existsSync(join(ctx.runDir, RUN.end))) return { code: 2, text: "This run has already ended. Stop now." };
		return { code: 0, text: await carryOut(command, args, ctx, deps) };
	} catch (error) {
		if (error instanceof Refusal) return { code: 2, text: error.message };
		return { code: 2, text: `${command} failed: ${error instanceof Error ? error.message : String(error)}\nFix the cause if it is yours, then call it again.` };
	}
}

async function carryOut(command: string, args: readonly string[], ctx: RunContext, deps: CommandDeps): Promise<string> {
	const own = ownSecrets(deps.exec, { hosts: ctx.repos.flatMap((repo) => (repo.gitlab ? [repo.gitlab] : [])) }, deps.env);
	const w = workspaces(deps.git, own);
	/** What an agent writes here is posted on the issue. */
	const clean = async (...texts: readonly string[]): Promise<void> => {
		const kinds = secretsIn(texts.join("\n"), await own());
		if (kinds.length > 0) refuse(command, [`the text holds ${kinds.join(" and ")}`], LEAVE_OUT);
	};
	const ws = workspaceOf(ctx);
	/** Commits a file only code writes, and gives the revision that holds it. */
	const commitOwn = async (file: string, text: string, message: string): Promise<Revision> => {
		await w.commit(ws, ctx.home, { [specFile(ctx, file)]: text }, message);
		return w.revision(ws);
	};
	switch (command) {
		case "evidence":
			return evidence(ctx, args, deps.cwd, await own());
		case "friction": {
			const note = one(flagsOf(command, args, ["note"]), "note") || refuse(command, ["--note is required"]);
			appendFileSync(join(ctx.runDir, RUN.friction), `${JSON.stringify({ role: ctx.role, note })}\n`);
			return "friction noted; carry on.";
		}
		case "ask": {
			const question = one(flagsOf(command, args, ["question"]), "question") || refuse(command, ["--question is required"]);
			await clean(question);
			end(ctx, { how: "asked", question });
			return "Question recorded; Flywheel passes it to the dev. Stop now and do nothing else. This session resumes with the answer.";
		}
		case "finish": {
			const flags = flagsOf(command, args, ["outcome", "summary", "next"]);
			const [outcome, summary, next] = [one(flags, "outcome"), one(flags, "summary"), one(flags, "next")];
			const wrong = [
				...(OUTCOMES.includes(outcome) ? [] : [`--outcome must be one of ${OUTCOMES.join(", ")}`]),
				...(summary ? [] : ["--summary is required: what changed, what is proven, what is not"]),
				...(next ? [] : ['--next is required: the next action for whoever continues ("none" when done)']),
			];
			if (wrong.length > 0) refuse(command, wrong);
			await clean(summary, next);
			const problems = await finishProblems(ctx, outcome as Outcome, { exec: deps.exec, w });
			if (problems.length > 0) refuse(command, problems, "Fix these, then call finish again. If you cannot, finish with --outcome blocked.");
			const revision = await commitOwn("handoffs.md", renderHandoff(ctx, outcome as Outcome, summary, next), "flywheel: handoff");
			end(ctx, { how: "finished", outcome: outcome as Outcome, summary, revision });
			return `finished (${outcome}) at ${showHeads(revision)}. Flywheel takes it from here. Stop now.`;
		}
		default: {
			const earlier = earlierRounds(ctx);
			const said = await deps.stdin();
			await clean(said);
			const parsed = parseSubmission(said, openAfter(earlier, ctx.wishes).map((f) => f.id), ctx.repos.map((r) => r.name));
			if ("problems" in parsed) return refuse(command, parsed.problems, `Send one JSON object on stdin, shaped like this:\n${SHAPE}`);
			const round = { ...toRound(parsed.ok, earlier, ctx.run, await w.revision(ws)), ...(ctx.ofSlices ? { ofSlices: true as const } : {}) };
			const rounds = [...earlier, round];
			const revision = await commitOwn("review.md", renderReview(rounds, ctx.wishes), `flywheel: review round ${rounds.length}`);
			writeJson(join(ctx.runDir, RUN.review), round);
			end(ctx, { how: "reviewed", open: toKernel(openAfter(rounds, ctx.wishes)), revision });
			return `review recorded for ${showHeads(round.revision)}: ${round.findings.length} new, ${round.findings.filter((f) => f.blocking).length} blocking. Flywheel decides the verdict. Stop now.`;
		}
	}
}
