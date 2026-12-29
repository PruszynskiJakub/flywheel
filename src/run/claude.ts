import { join, resolve } from "node:path";
import { type RepoName } from "../kernel/fact.ts";
import { ENV_SCRATCH, RUN, type RunContext, scratchOf } from "./context.ts";
import { claudeTmpOf, SHELL } from "./sandbox.ts";

/** Defined per machine: only the dev knows what theirs can run. */
export interface Executor {
	readonly harness: "claude" | "pi";
	readonly model: string;
	/** `off` is for pi only. */
	readonly effort: "off" | "low" | "medium" | "high" | "xhigh" | "max";
	/** Whether agents load the dev's own settings, skills, plugins and memory. Default false: the same run on every machine. */
	readonly personal?: boolean;
	/** Credentials that agents may read after all: paths, and `$NAME` for a variable. */
	readonly mayRead?: readonly string[];
	/** Folders that their commands may write besides the story's. */
	readonly mayWrite?: readonly string[];
	/** Whether each command runs in a sandbox. Default `commands`, and then no agent starts where there is none. */
	readonly sandbox?: "commands" | "none";
	/** The program. Default: the name of the harness. */
	readonly bin?: string;
}

/** How to start an agent. The message goes in on stdin. */
export interface Launch {
	readonly argv: readonly string[];
	/** Written into the run's folder first. */
	readonly files: Readonly<Record<string, string>>;
	readonly env: Readonly<Record<string, string>>;
}

/** Flywheel's own folder. */
export const PACKAGE = resolve(import.meta.dir, "../..");

export const shellQuote = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);
export const shellJoin = (argv: readonly string[]): string => argv.map(shellQuote).join(" ");

/** What the repos bring along, as the base has it: what an agent changed there would run outside the sandbox. */
export interface FromRepos {
	/** The text of each repo's `.mcp.json`. */
	readonly mcp: Readonly<Record<RepoName, string>>;
	/** Whether the home's `.claude` folder is the base's. */
	readonly settings: boolean;
}

export const SERVER = "flywheel";

export function claude(ctx: RunContext, executor: Executor, system: string, resumes: boolean, repos: FromRepos, plugin: string | null): Launch {
	const settings = join(ctx.runDir, RUN.settings);
	// With its arguments apart, a hook is not run through the shell, and so not in the sandbox.
	const onEvent = (event: string) => [{ matcher: "*", hooks: [{ type: "command", command: join(ctx.runDir, RUN.bin), args: ["hook", event] }] }];
	const own = { mcpServers: { [SERVER]: { command: join(ctx.runDir, RUN.bin), args: ["mcp"] } } };
	// An agent that nobody watches gets no way into the dev's mail, chat or files: only the MCP servers
	// the repos themselves set up. Those run in the sandbox, as every command does.
	const servers: Record<string, string> = { [join(RUN.mcp, `${SERVER}.json`)]: `${JSON.stringify(own, null, "\t")}\n`, ...Object.fromEntries(Object.entries(repos.mcp).map(([repo, text]) => [join(RUN.mcp, "repos", `${repo}.json`), text])) };
	const sources = [...(executor.personal ? ["user"] : []), ...(repos.settings ? ["project"] : []), ...(executor.personal && repos.settings ? ["local"] : [])];
	return {
		argv: [
			executor.bin ?? "claude",
			"-p",
			...["--model", executor.model],
			...["--effort", executor.effort],
			...[resumes ? "--resume" : "--session-id", ctx.sessionId],
			...["--append-system-prompt", system],
			...["--settings", settings],
			...["--permission-mode", "auto"],
			...(plugin === null ? [] : ["--plugin-dir", plugin]),
			...["--add-dir", ctx.dir, ctx.runDir],
			...["--setting-sources", sources.join()],
			// It would make a clone outside the sandbox.
			...["--disallowedTools", "EnterWorktree,ExitWorktree"],
			"--strict-mcp-config",
			...Object.keys(servers).flatMap((path) => ["--mcp-config", join(ctx.runDir, path)]),
			...["--output-format", "stream-json", "--verbose"],
		],
		files: {
			...servers,
			[RUN.settings]: `${JSON.stringify(
				{
					...(executor.personal ? {} : { autoMemoryEnabled: false }),
					// These win over the project's settings, which could turn the guard and the sandbox off.
					disableAllHooks: false,
					env: claudeEnv(ctx),
					permissions: { allow: [`mcp__${SERVER}`] },
					hooks: { PreToolUse: onEvent("pre-tool-use"), PostToolUse: onEvent("post-tool-use") },
				},
				null,
				"\t",
			)}\n`,
		},
		env: claudeEnv(ctx),
	};
}

/** What Claude Code has to know of the sandbox. It gives every command line to the prefix: of the Bash and Monitor tools, of MCP servers, and of hooks. */
export function claudeEnv(ctx: Pick<RunContext, "runDir" | "box">): Record<string, string> {
	return {
		[ENV_SCRATCH]: scratchOf(ctx),
		// `finish` runs the checks.
		MCP_TOOL_TIMEOUT: String(2 * 60 * 60_000),
		...(ctx.box ? { CLAUDE_CODE_SHELL_PREFIX: join(ctx.runDir, RUN.shell), CLAUDE_CODE_TMPDIR: claudeTmpOf(scratchOf(ctx)), CLAUDE_CODE_SHELL: SHELL, SHELL } : {}),
	};
}
