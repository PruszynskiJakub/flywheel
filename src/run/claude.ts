import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homeOf, RUN, type RunContext } from "./context.ts";

/** Defined per machine: only the dev knows what theirs can run. */
export interface Executor {
	readonly harness: "claude";
	readonly model: string;
	readonly effort: "low" | "medium" | "high" | "xhigh" | "max";
	/** Whether agents load the dev's own settings, skills, plugins and memory. Default false: the same run on every machine. */
	readonly personal?: boolean;
	/** Credentials that agents may read after all: paths, and `$NAME` for a variable. */
	readonly mayRead?: readonly string[];
	/** The program. Default `claude`. */
	readonly bin?: string;
}

/** How to start an agent. The message goes in on stdin. */
export interface Launch {
	readonly argv: readonly string[];
	/** Written into the run's folder first. */
	readonly files: Readonly<Record<string, string>>;
}

/** Flywheel's own folder. It is a Claude Code plugin too, which is how its skills reach the agents. */
export const PACKAGE = resolve(import.meta.dir, "../..");

export const shellQuote = (word: string): string => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);
export const shellJoin = (argv: readonly string[]): string => argv.map(shellQuote).join(" ");

export function claude(ctx: RunContext, executor: Executor, system: string, resumes: boolean): Launch {
	const settings = join(ctx.runDir, RUN.settings);
	const onEvent = (event: string) => [{ matcher: "*", hooks: [{ type: "command", command: shellJoin([join(ctx.runDir, RUN.bin), "hook", event]) }] }];
	// An agent that nobody watches gets no way into the dev's mail, chat or files: only the MCP servers
	// the repos themselves set up.
	const servers = [homeOf(ctx), ...ctx.repos.filter((repo) => repo.writable && repo.name !== ctx.home)].map((repo) => join(repo.path, ".mcp.json")).filter(existsSync);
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
			...["--plugin-dir", PACKAGE],
			...["--add-dir", ctx.dir, ctx.runDir],
			...(executor.personal ? [] : ["--setting-sources", "project"]),
			"--strict-mcp-config",
			...servers.flatMap((path) => ["--mcp-config", path]),
			...["--output-format", "stream-json", "--verbose"],
		],
		files: { [RUN.settings]: `${JSON.stringify({ ...(executor.personal ? {} : { autoMemoryEnabled: false }), hooks: { PreToolUse: onEvent("pre-tool-use"), PostToolUse: onEvent("post-tool-use") } }, null, "\t")}\n` },
	};
}
