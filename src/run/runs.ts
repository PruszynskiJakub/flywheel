import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { agentHome, type Background, type Workspace, type workspaces } from "../git/workspace.ts";
import type { Effect, Millis, Observation, RepoName, Role, RunEnd, RunId, StoryId } from "../kernel/fact.ts";
import { isMerged, lastRun, type Story } from "../kernel/story.ts";
import { answerMessage, firstMessage, PROOF_FILE, proofOf, type Remark, remindMessage, systemPrompt } from "./briefing.ts";
import { canHide, confined, hiddenFiles, isHiddenVariable, npmrcWithoutLogin, PI_LOGIN, sandboxProfile } from "./credentials.ts";
import { claude, type Executor, PACKAGE, shellJoin } from "./claude.ts";
import { pi } from "./pi.ts";
import { type Box, boxOf, boxTrouble, claudeTmpOf, dropTmp, furnish, tmpOf } from "./sandbox.ts";
import { taskOutputs } from "../agent/shell.ts";
import { protectedProblems } from "../agent/finish.ts";
import { earlierRounds, type Finding, openAfter } from "../agent/review.ts";
import { BUILTIN_PROTECTED, type CheckRun, ENV_RUN_DIR, type Evidence, evidenceBook, type IssueRef, ownFiles, readJson, RUN, type RunContext, type RunRepo, scratchOf, short, type UserStory, writeJson } from "./context.ts";
import { preparations, type Preparations } from "./preparations.ts";
import * as agent from "./process.ts";
import { aboutSkill, packSkills, skillFile } from "./skills.ts";
import type { Failure } from "../forge/pulls.ts";
import type { Wall } from "../wall.ts";

/** What a story's runs work with. It comes from the issue, the spec and the configs. */
export interface Assignment {
	readonly title: string;
	readonly issue: IssueRef | null;
	readonly dir: string;
	readonly branch: string;
	readonly home: RepoName;
	readonly repos: readonly { readonly name: RepoName; readonly slug: string; /** The GitLab it is on. Null: GitHub. */ readonly gitlab: string | null; readonly clone: string; readonly origin: string | null; readonly base: string; readonly checks: readonly string[]; readonly wall: Wall | null }[];
	/** In which to merge the PRs of the repos other than the home. People are told; nothing holds them to it. */
	readonly order: readonly RepoName[];
	readonly specDir: string;
	/** Where the spec comes from; null when it is on the base already. */
	readonly spec: { readonly branch: string; readonly sha: string } | null;
	/** Taken off the issue when the story is over. */
	readonly label: string | null;
	readonly stories: readonly UserStory[];
	/** On top of the built-in ones. */
	readonly protected: readonly string[];
	/** Rule files to read, as `<repo>/<path>`. The ones any repo may have are found by themselves. */
	readonly rules: readonly string[];
	readonly executors: Readonly<Record<Role, Executor>>;
	/** Folders of the skills that every agent chooses from. */
	readonly skills: readonly string[];
	readonly runMinutes: number;
	readonly stallMinutes: number;
	readonly ports: { readonly from: number; readonly to: number };
}

export interface RunsDeps {
	/** Runs live in `<home>/runs/<story>/<run>`. */
	readonly home: string;
	readonly assignment: (story: StoryId) => Assignment;
	readonly w: ReturnType<typeof workspaces>;
	readonly now: () => Millis;
	/** How to call Flywheel, for the agent's commands and hooks. */
	readonly self?: readonly string[];
	/** Outlives this object, which is made anew on every pass. */
	readonly preparing?: Preparations;
}

/** What a run is told beside the spec. */
export interface Material {
	readonly remarks?: readonly Remark[];
	readonly failures?: Readonly<Record<RepoName, readonly Failure[]>>;
	readonly issue?: string | null;
}

/** How long an agent may go on after its last command was accepted. */
const LAST_WORDS = 60_000;

/** A story's folder name, as `owner/name-42`. Plain characters only: agents build in there, and some tools take no `%` or `#`. */
export const folderOf = (story: StoryId): string => story.replace("#", "-").replace("~", ".");
export const runsOf = (home: string, story: StoryId): string => join(home, "runs", folderOf(story));
export const runDirOf = (home: string, story: StoryId, run: RunId): string => join(runsOf(home, story), run);

/** The usual names of a repo's rules for agents. */
const RULE_FILES = ["AGENTS.md", "CLAUDE.md"];

type RunEffect = Extract<Effect, { do: "run" }>;

/** Credentials that are the watch's, and the marks of a Claude session the watch may itself run in. */
const NOT_FOR_AGENTS = /^(GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GITLAB_TOKEN|GLAB_TOKEN|LANGFUSE_.*|FLYWHEEL_.*|CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(ENTRYPOINT|EXECPATH|SESSION_.*|CHILD_.*|MESSAGING_.*|STARTER_.*))$/;

export function agentEnv(runDir: string, ports: Assignment["ports"], mayRead: readonly string[] = [], from: Readonly<Record<string, string | undefined>> = process.env): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(from)) if (value !== undefined && !NOT_FOR_AGENTS.test(name) && !isHiddenVariable(name, mayRead)) env[name] = value;
	return { ...env, [ENV_RUN_DIR]: runDir, FLYWHEEL_BIN: join(runDir, RUN.bin), FLYWHEEL_PORT_BASE: String(ports.from) };
}

/** The last words of a process that ended without a result, such as a login that expired. `inOrder`: nothing went wrong, it just stopped. */
function lastWords(runDir: string): { readonly words: string; readonly inOrder: boolean } {
	const log = join(runDir, RUN.log);
	const last = existsSync(log) ? (readFileSync(log, "utf8").trimEnd().split("\n").at(-1) ?? "") : "";
	try {
		const { type, result, is_error } = JSON.parse(last) as { type?: unknown; result?: unknown; is_error?: unknown };
		return { words: typeof result === "string" ? `: ${result.slice(0, 500)}` : "", inOrder: type === "result" && is_error === false };
	} catch {
		return { words: last ? `: ${last.slice(0, 500)}` : "", inOrder: false };
	}
}

/** The checks that passed in the last builder's `finish`, for each repo that is still at the commit it handed over. */
export function passedChecks(story: Story, heads: Readonly<Record<RepoName, string>>, dirOf: (run: RunId) => string): { readonly run: CheckRun; readonly text: string }[] {
	const builder = story.runs.findLast((run) => run.role === "builder");
	if (builder?.end?.how !== "finished" || !["ready", "ready-fast"].includes(builder.end.outcome)) return [];
	const { revision } = builder.end;
	const dir = dirOf(builder.id);
	return (readJson<CheckRun[]>(join(dir, RUN.checkList)) ?? []).flatMap((run) => (heads[run.repo] === revision.heads[run.repo] && existsSync(join(dir, run.file)) ? [{ run, text: readFileSync(join(dir, run.file), "utf8") }] : []));
}

/** What an agent's commands may do: a builder changes and commits the story's repos, a reviewer commits nothing. */
function boxFor(ctx: Omit<RunContext, "box">, { sandbox = "commands", personal = false, mayRead = [], mayWrite = [] }: Executor): Box | null {
	if (sandbox === "none") return null;
	const wrong = boxTrouble();
	if (wrong !== null) throw new Error(`no agent is started, as its commands cannot be kept in a sandbox: ${wrong}. \`sandbox: none\` in the machine config lets agents run without one`);
	const scratch = scratchOf(ctx);
	return boxOf({
		// A hook in the project's settings would run outside.
		repos: ctx.repos.map(({ name, path, writable }) => ({ path, files: writable, commits: writable && ctx.role === "builder", locked: name === ctx.home ? [".claude"] : [] })),
		home: agentHome(ctx.dir),
		tmp: tmpOf(scratch),
		// A handoff may name notes that an earlier run left in its scratch folder.
		read: [ctx.dir, ctx.runDir, ...ctx.earlier.map((runDir) => scratchOf({ runDir }))],
		write: [scratch],
		mayRead: [...mayRead, ...(personal ? ["CLAUDE.md", "agents", "commands", "plugins", "rules", "skills"].map((name) => `~/.claude/${name}`) : [])],
		mayWrite,
	});
}

/** Each failed check's log as a file in the run's folder. */
function ciFiles(failures: Readonly<Record<RepoName, readonly Failure[]>>): Record<string, string> {
	const files: Record<string, string> = {};
	for (const [repo, failed] of Object.entries(failures)) {
		for (const { name, url, log } of failed) {
			const plain = name.replace(/[^\w.-]+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 80) || "check";
			let at = join(RUN.ci, repo, `${plain}.log`);
			// Two workflows may have a job of the same name.
			for (let i = 2; at in files; i++) at = join(RUN.ci, repo, `${plain}-${i}.log`);
			files[at] = `${name}${url ? `\n${url}` : ""}\n\n${log.trimEnd()}\n`;
		}
	}
	return files;
}

export function runs({ home, assignment, w, now, self = [process.execPath, join(PACKAGE, "src/cli.ts")], preparing = preparations() }: RunsDeps) {
	const dirOf = (story: StoryId, run: RunId): string => runDirOf(home, story, run);

	/** The story's repos as they stand: one whose PR has merged is only read from then on. */
	function reposOf(story: Story): RunRepo[] {
		const a = assignment(story.id);
		return a.repos.map((repo) => ({
			...repo,
			path: join(a.dir, repo.name),
			writable: story.repos.some((plan) => plan.name === repo.name && plan.access === "changes") && !isMerged(story, repo.name),
			own: repo.name === a.home ? ownFiles(a.specDir) : [],
		}));
	}

	/** The end that a run left, looked at again: what it hands over must be there, and must not change the rules it is judged by. */
	async function endOf(story: Story, run: RunId): Promise<RunEnd | null> {
		const runDir = dirOf(story.id, run);
		const end = readJson<RunEnd>(join(runDir, RUN.end));
		if (end?.how !== "finished" && end?.how !== "reviewed") return end;
		const { dir, branch } = assignment(story.id);
		const ws: Workspace = { dir, branch, sites: reposOf(story) };
		for (const [name, sha] of Object.entries(end.revision.heads)) if (!(await w.has(ws, name, sha))) return { how: "lost", why: `it says that it handed over ${name} ${short(sha)}, and there is no such commit` };
		const ctx = readJson<RunContext>(join(runDir, RUN.context));
		const held = ctx && end.how === "finished" && ["ready", "ready-fast", "sliced"].includes(end.outcome) ? await protectedProblems(ctx, w) : [];
		return held.length > 0 ? { how: "lost", why: held.join(" ") } : end;
	}

	/** Ends the agent, and takes its commits to where it cannot reach them. */
	async function stopAgent(story: Story, run: RunId): Promise<void> {
		const runDir = dirOf(story.id, run);
		await agent.end(runDir);
		dropTmp(scratchOf({ runDir }));
		const { dir, branch } = assignment(story.id);
		// What `finish` handed over is there already. A repo that cannot be read is told of when it is needed.
		if (agent.wasStarted(runDir)) await w.collect({ dir, branch, sites: reposOf(story) }).catch(() => {});
	}

	return {
		workspace(story: Story): Workspace {
			const { dir, branch } = assignment(story.id);
			return { dir, branch, sites: reposOf(story) };
		},

		/** Has a run started in the background, and says "not yet" until its agent is there. */
		async begin(story: Story, effect: RunEffect, material: () => Promise<Material> = async () => ({})): Promise<"not yet" | void> {
			if (agent.wasStarted(dirOf(story.id, effect.run))) return preparing.giveUp(story.id);
			return preparing.begin(story.id, effect.run, async (background) => this.start(story, effect, await material(), background));
		},

		/** Prepares the workspace, writes the run's folder and starts the agent. A run that was started is left alone. */
		async start(story: Story, effect: RunEffect, { remarks = [], failures = {}, issue = null }: Material = {}, background?: Background): Promise<void> {
			const runDir = dirOf(story.id, effect.run);
			if (agent.wasStarted(runDir)) return;
			const a = assignment(story.id);
			const ws = this.workspace(story);
			// The dev has just said how to go on, so they know what they pushed. Otherwise such a commit stops the story.
			const takesTheirs = ["pushed", "respec", "wish"].includes(effect.cause.why);
			await w.prepare(ws, takesTheirs, background);
			background?.signal.throwIfAborted();
			if (a.spec) await w.carry(ws, a.home, a.spec.sha, a.specDir, `spec: ${a.title}`);
			const theirs: Record<RepoName, readonly string[]> = {};
			for (const { name } of takesTheirs ? ws.sites.filter((site) => site.writable) : []) {
				const conflicts = await w.mergeTheirs(ws, name);
				if (conflicts) theirs[name] = conflicts;
			}
			const merges: Record<RepoName, readonly string[]> = {};
			if (effect.cause.why === "repair") for (const { repo } of effect.cause.repairs) merges[repo] = await w.mergeBase(ws, repo);

			const asked = effect.resumes === null ? null : readJson<RunContext>(join(dirOf(story.id, effect.resumes), RUN.context));
			const startedAt = now();
			const executor = a.executors[effect.role];
			const base: Omit<RunContext, "box"> = {
				run: effect.run,
				story: story.id,
				role: effect.role,
				title: a.title,
				issue: a.issue,
				runDir,
				earlier: story.runs.filter((run) => run.id !== effect.run).map((run) => dirOf(story.id, run.id)),
				dir: a.dir,
				branch: a.branch,
				home: a.home,
				repos: reposOf(story),
				specDir: a.specDir,
				spec: a.spec?.sha ?? null,
				stories: a.stories,
				// This run is in the story already, as its last.
				wishes: story.wishes.filter((wish) => wish.after < story.runs.length),
				...(effect.cause.why === "review" && effect.cause.slices ? { ofSlices: true as const } : {}),
				protected: [...BUILTIN_PROTECTED, ...a.protected],
				sessionId: asked?.sessionId ?? crypto.randomUUID(),
				startedAt,
				deadline: startedAt + a.runMinutes * 60_000,
				stallMinutes: a.stallMinutes,
			};
			const ctx: RunContext = { ...base, box: boxFor(base, executor) };
			const scratch = scratchOf(ctx);
			const homePath = join(a.dir, a.home);
			// Locked even when there is none yet. Git does not see an empty folder.
			if (ctx.box) mkdirSync(join(homePath, ".claude"), { recursive: true });
			const isSettings = (file: string): boolean => file.toLowerCase().startsWith(".claude/");
			const settings = !(await w.changed(ws, a.home)).some(isSettings) && !(await w.unclean(ws)).some((file) => file.startsWith(`${a.home}/`) && isSettings(file.slice(a.home.length + 1)));
			const mcp: Record<RepoName, string> = {};
			for (const { name } of [...ctx.repos.filter((repo) => repo.name === a.home), ...ctx.repos.filter((repo) => repo.writable && repo.name !== a.home)]) {
				const text = await w.baseFile(ws, name, ".mcp.json");
				if (text !== null) mcp[name] = `${text}\n`;
			}
			// As the base has them: the branch may have changed the rules it is judged by.
			const named = ctx.repos.filter((repo) => repo.writable).flatMap((repo) => RULE_FILES.map((file) => `${repo.name}/${file}`));
			const rules: Record<string, string> = {};
			for (const at of new Set([...named, ...a.rules])) {
				const [repo = "", ...path] = at.split("/");
				const text = await w.baseFile(ws, repo, path.join("/"));
				if (text !== null) rules[at] = text;
			}
			const ci = ciFiles(failures);
			const heads = await w.heads(ws);
			const passed = effect.role === "reviewer" ? passedChecks(story, heads, (run) => dirOf(story.id, run)) : [];
			const before = story.runs.find((run) => run.id === effect.resumes);
			const message =
				asked && before?.end?.how === "asked"
					? answerMessage(before.end.question, before.answer ?? "", remarks)
					: asked
					? remindMessage(effect.role)
					: firstMessage({ ctx, cause: effect.cause, story, heads, merges, theirs, remarks, logs: Object.keys(ci), passed: passed.map(({ run }) => run), rules: Object.keys(rules), issue: issue !== null, harness: executor.harness, skills: a.skills.map((path) => (executor.harness === "pi" ? { ...aboutSkill(path), name: skillFile(runDir, path) } : aboutSkill(path))), order: a.order, ports: a.ports });
			const system = systemPrompt(effect.role);
			mkdirSync(runDir, { recursive: true });
			const plugin = packSkills(runDir, a.skills);
			const { argv, files, env } = executor.harness === "pi" ? pi(ctx, executor, { mcp, settings }) : claude(ctx, executor, system, asked !== null, { mcp, settings }, plugin);
			// A sandbox cannot start another, so this one is only for commands that have none.
			const hidden = ctx.box === null && canHide() ? hiddenFiles([...(executor.mayRead ?? []), ...(executor.harness === "pi" ? [`~/${PI_LOGIN}`] : [])]) : [];
			// Without a file that npm may read, yarn stops at the one it may not.
			const hidesNpmrc = hidden.some((path) => path.endsWith("/.npmrc"));

			mkdirSync(scratch, { recursive: true });
			if (ctx.box) {
				furnish(ctx.box);
				for (const dir of [claudeTmpOf(scratch), taskOutputs(ctx)]) mkdirSync(dir, { recursive: true, mode: 0o700 });
			}
			const all: Record<string, string> = {
				...files,
				[RUN.prompt]: message,
				[RUN.system]: system,
				[RUN.launch]: agent.launchScript(hidden.length > 0 ? confined(argv, join(runDir, RUN.sandbox)) : argv, homePath),
				...(hidden.length > 0 ? { [RUN.sandbox]: sandboxProfile(hidden) } : {}),
				...(hidesNpmrc ? { [RUN.npmrc]: npmrcWithoutLogin() } : {}),
				...ci,
				...Object.fromEntries(passed.map(({ run, text }) => [run.file, text])),
				...(issue === null ? {} : { [RUN.issue]: issue }),
				[RUN.bin]: `#!/bin/sh\nexec ${shellJoin(self)} "$@"\n`,
				[RUN.shell]: `#!/bin/sh\nexec ${shellJoin(self)} box "$@"\n`,
				...(effect.role === "reviewer" ? { [PROOF_FILE]: proofOf(ctx) } : {}),
			};
			for (const [name, text] of Object.entries(all)) {
				mkdirSync(dirname(join(runDir, name)), { recursive: true });
				writeFileSync(join(runDir, name), text);
			}
			for (const [at, text] of Object.entries(rules)) {
				mkdirSync(dirname(join(runDir, RUN.rules, at)), { recursive: true });
				writeFileSync(join(runDir, RUN.rules, at), `${text}\n`);
			}
			for (const program of [RUN.bin, RUN.shell]) chmodSync(join(runDir, program), 0o755);
			writeJson(join(runDir, RUN.context), ctx);
			// The last look: from here on it is an agent, which is ended in another way.
			background?.signal.throwIfAborted();
			await agent.launch(runDir, { ...agentEnv(runDir, a.ports, executor.mayRead), ...env, ...(hidesNpmrc ? { NPM_CONFIG_USERCONFIG: join(runDir, RUN.npmrc) } : {}) });
		},

		/** What the story's runs have proven, and the review findings still open. */
		record(story: Story): { readonly book: ReadonlyMap<number, Evidence>; readonly open: readonly Finding[] } {
			const earlier = story.runs.map((run) => dirOf(story.id, run.id));
			return { book: evidenceBook({ earlier, spec: assignment(story.id).spec?.sha ?? null }), open: openAfter(earlierRounds({ earlier }), story.wishes) };
		},

		/** Ends the current run now, whatever it is doing. What it finished before that counts. */
		async halt(story: Story, why: string): Promise<Observation[]> {
			const run = lastRun(story);
			if (!run) return [];
			const runDir = dirOf(story.id, run.id);
			await preparing.giveUp(story.id);
			await stopAgent(story, run.id);
			if (run.end) return [];
			// Never started, and nobody wants it any more.
			if (!agent.wasStarted(runDir)) return [{ type: "ended", run: run.id, end: { how: "lost", why } }];
			return [{ type: "ended", run: run.id, end: (await endOf(story, run.id)) ?? { how: "lost", why } }];
		},

		/** How the current run ended, if it has. Ends a process that is done, late or silent. */
		async observe(story: Story): Promise<Observation[]> {
			const run = lastRun(story);
			// A stop and going on again may both have come since the last pass. What was prepared before is not wanted then.
			await preparing.giveUp(story.id, run && !run.end ? run.id : null);
			if (!run || run.end) return [];
			const runDir = dirOf(story.id, run.id);
			// Not started yet: its effect is still pending.
			if (!agent.wasStarted(runDir)) return [];
			const result = (): RunEnd | null => readJson<RunEnd>(join(runDir, RUN.end));
			const ended = async (lost: string, more: { early?: true; silent?: true } = {}): Promise<Observation[]> => {
				await stopAgent(story, run.id);
				// It may have finished while we were looking.
				return [{ type: "ended", run: run.id, end: (await endOf(story, run.id)) ?? { how: "lost", why: lost, ...more } }];
			};
			if (result()) {
				// Let it say its last words: they hold what the run cost, and a session that asked is resumed later.
				const since = now() - statSync(join(runDir, RUN.end)).mtimeMs;
				return since < LAST_WORDS && (await agent.isAlive(runDir)) ? [] : ended("");
			}
			const ctx = readJson<RunContext>(join(runDir, RUN.context));
			if (!ctx) return ended("its folder has no run.json");
			if (!(await agent.isAlive(runDir))) {
				const { words, inOrder } = lastWords(runDir);
				return ended(`it stopped without finishing${words}`, inOrder ? { silent: true } : existsSync(join(runDir, RUN.activity)) ? {} : { early: true });
			}
			if (now() > ctx.deadline) return ended("it ran out of time");
			const activity = join(runDir, RUN.activity);
			const lastSign = Math.max(ctx.startedAt, existsSync(activity) ? statSync(activity).mtimeMs : 0);
			if (now() - lastSign > ctx.stallMinutes * 60_000) return ended(`no tool started or finished for ${ctx.stallMinutes} minutes`);
			return [];
		},
	};
}
