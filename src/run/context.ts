import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Site, Workspace } from "../git/workspace.ts";
import type { Box } from "./sandbox.ts";
import type { Millis, RepoName, Revision, Role, RunId, StoryId } from "../kernel/fact.ts";
import type { Wish } from "../kernel/story.ts";

export interface IssueRef {
	/** `owner/name` */
	readonly repo: string;
	readonly number: number;
	readonly url: string;
}

export interface UserStory {
	readonly number: number;
	readonly text: string;
}

export interface RunRepo extends Site {
	readonly path: string;
	/** The GitLab it is on. Null: GitHub. */
	readonly gitlab: string | null;
	/** Fast checks that `finish` runs in this repo. */
	readonly checks: readonly string[];
}

/** Everything a run's commands and hooks need, written to its folder before the agent starts. */
export interface RunContext {
	readonly run: RunId;
	readonly story: StoryId;
	readonly role: Role;
	readonly title: string;
	readonly issue: IssueRef | null;
	readonly runDir: string;
	/** Folders of the story's earlier runs, oldest first. Proof and review rounds are read from there. */
	readonly earlier: readonly string[];
	/** The story folder: every repo is a folder in it. */
	readonly dir: string;
	readonly branch: string;
	/** Name of the repo that holds the issue and the spec. */
	readonly home: RepoName;
	readonly repos: readonly RunRepo[];
	/** In the home repo. */
	readonly specDir: string;
	/** The commit the spec comes from; null when it is simply there. Proof for another spec does not count. */
	readonly spec: string | null;
	readonly stories: readonly UserStory[];
	/** What the dev has asked for since the work began. */
	readonly wishes: readonly Wish[];
	/** Globs, relative to each repo, that no agent may write. */
	readonly protected: readonly string[];
	/** This run reviews the slices, not work. */
	readonly ofSlices?: true;
	readonly sessionId: string;
	readonly startedAt: Millis;
	readonly deadline: Millis;
	readonly stallMinutes: number;
	/** What the agent's commands run in. Null when the machine config turns the sandbox off, and not there in a run from before it. */
	readonly box?: Box | null;
}

/** Files in a run's folder. */
export const RUN = {
	context: "run.json",
	/** How the run ended: a kernel RunEnd. Written last, and once. */
	end: "end.json",
	evidence: "evidence.jsonl",
	review: "review.json",
	friction: "friction.jsonl",
	/** Touched by the hooks on every tool call: its time is the last sign of life. */
	activity: "activity",
	/** When the agent was last told how much time it has left. */
	clock: "clock",
	started: "started",
	log: "agent.log",
	prompt: "prompt.md",
	system: "system.md",
	settings: "claude-settings.json",
	/** What the extension for pi goes by. */
	pi: "pi.json",
	launch: "launch.sh",
	/** What $FLYWHEEL_BIN points at. */
	bin: "flywheel",
	/** What the harness hands every command line to. */
	shell: "in-the-box",
	/** The one folder of the run that commands may write in. */
	scratch: "scratch",
	/** The issue with its comments, as it was when the run began. */
	issue: "issue.md",
	/** The MCP servers: Flywheel's own, and those of the repos as the base has them. */
	mcp: "mcp",
	/** The repos' rule files as the base has them, `rules/<repo>/<path>`. */
	rules: "rules",
	/** Logs of the CI checks that failed, `ci/<repo>/<check>.log`. */
	ci: "ci",
	/** What the checks printed when `finish` ran them, and a list of them. Of a run that finished `ready`, all have passed. */
	checks: "checks",
	checkList: "checks.json",
	/** The skills this run was given, as a Claude Code plugin. */
	skills: "skills",
	/** What macOS keeps the agent from when its commands are in no sandbox. */
	sandbox: "sandbox.sb",
	npmrc: "npmrc",
} as const;

export const ENV_RUN_DIR = "FLYWHEEL_RUN_DIR";
export const ENV_SCRATCH = "FLYWHEEL_SCRATCH";
export const scratchOf = (ctx: Pick<RunContext, "runDir">): string => join(ctx.runDir, RUN.scratch);

export const BUILTIN_PROTECTED: readonly string[] = [
	".agents/flywheel.yaml",
	"**/AGENTS.md",
	"**/CLAUDE.md",
	".claude/**",
	".mcp.json",
	".agents/skills/**",
	".agents/specs/**/spec.md",
	".agents/specs/**/handoffs.md",
	".agents/specs/**/review.md",
];

export const specFile = (ctx: Pick<RunContext, "specDir">, name: string): string => join(ctx.specDir, name);
/** One markdown file per slice, in the spec folder. */
export const SLICES = "slices";
export function slicesOf(ctx: RunContext): string[] {
	const dir = join(homeOf(ctx).path, specFile(ctx, SLICES));
	// A link could lead to a folder of the dev's.
	const own = existsSync(dir) && realpathSync(dir) === join(realpathSync(homeOf(ctx).path), specFile(ctx, SLICES));
	return own ? readdirSync(dir).filter((name) => name.endsWith(".md")).sort() : [];
}
/** Files in the home repo that only code writes. */
export const ownFiles = (specDir: string): string[] => [join(specDir, "handoffs.md"), join(specDir, "review.md")];

export const workspaceOf = (ctx: RunContext): Workspace => ({ dir: ctx.dir, branch: ctx.branch, sites: ctx.repos });

export function homeOf(ctx: RunContext): RunRepo {
	const home = ctx.repos.find((repo) => repo.name === ctx.home);
	if (!home) throw new Error(`the run has no ${ctx.home} repo`);
	return home;
}

export function writeJson(path: string, value: unknown): void {
	const partial = `${path}.partial`;
	writeFileSync(partial, `${JSON.stringify(value, null, "\t")}\n`);
	renameSync(partial, path);
}

export const readJson = <T>(path: string): T | null => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null);

export function readContext(env: Readonly<Record<string, string | undefined>>): RunContext | null {
	const dir = env[ENV_RUN_DIR];
	if (!dir) return null;
	try {
		const ctx = readJson<RunContext>(join(dir, RUN.context));
		return ctx && ctx.runDir === dir && Array.isArray(ctx.repos) && Array.isArray(ctx.protected) ? ctx : null;
	} catch {
		return null;
	}
}

/** A check that `finish` ran. */
export interface CheckRun {
	readonly repo: RepoName;
	readonly check: string;
	readonly seconds: number;
	/** What it printed, in the run's folder. */
	readonly file: string;
}

export type Verdict = "pass" | "fail" | "person" | "unverified";

export interface Evidence {
	readonly spec: string | null;
	readonly story: number;
	readonly verdict: Verdict;
	readonly proof: string;
	readonly repro: string | null;
	/** Paths in the home repo. */
	readonly files: readonly string[];
}

/** The latest verdict on each user story of this spec, over this run and the ones before it. */
export function evidenceBook(ctx: { readonly earlier: readonly string[]; readonly runDir?: string; readonly spec: string | null }): ReadonlyMap<number, Evidence> {
	const book = new Map<number, Evidence>();
	for (const dir of [...ctx.earlier, ...(ctx.runDir === undefined ? [] : [ctx.runDir])]) {
		const path = join(dir, RUN.evidence);
		if (!existsSync(path)) continue;
		for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
			const evidence = JSON.parse(line) as Evidence;
			if (evidence.spec === ctx.spec) book.set(evidence.story, evidence);
		}
	}
	return book;
}

export const short = (sha: string): string => sha.slice(0, 7);
export const showHeads = (revision: Revision): string =>
	Object.entries(revision.heads)
		.map(([name, sha]) => `${name} ${short(sha)}`)
		.join(", ");
