/** `flywheel box <command line>`: what Claude Code runs in place of a command line. It runs that one in the sandbox. */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ENV_SCRATCH, homeOf, readContext, RUN, type RunContext, scratchOf } from "../run/context.ts";
import { type Box, boxed, claudeTmpOf, commandEnv, furnish, realish, SHELL, shows } from "../run/sandbox.ts";

/** Where Claude Code keeps long results of this session, and tells the agent to read them. */
export function savedOutputs(ctx: Pick<RunContext, "sessionId">, home = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")): string[] {
	const projects = join(home, "projects");
	return existsSync(projects) ? readdirSync(projects).map((project) => join(projects, project, ctx.sessionId, "tool-results")).filter(existsSync) : [];
}
/** What it saved of commands that run in the background. */
export const taskOutputs = (ctx: Pick<RunContext, "runDir">): string => join(claudeTmpOf(scratchOf(ctx)), `claude-${process.getuid?.() ?? 0}`);

/** Whether this line starts Flywheel's own MCP server, which has to be outside. A line of the agent's always has more in it. */
export const startsServer = (line: string, ctx: Pick<RunContext, "runDir">): boolean => line.trim().replace(/['"\\]/g, "") === `${join(ctx.runDir, RUN.bin)} mcp`;

/** The file by which Claude Code learns in which folder a command ended. The only one outside the box that a command writes. */
export function cwdFile(line: string, ctx: Pick<RunContext, "runDir">): string | null {
	const file = /pwd -P >\| '?(\/[^\s']+\/claude-[0-9a-f]+-cwd)'?\s*$/.exec(line)?.[1];
	return file !== undefined && realish(dirname(file)) === realish(claudeTmpOf(scratchOf(ctx))) ? file : null;
}

export async function shell(line: string, env: Readonly<Record<string, string | undefined>>, cwd: string, serve: () => Promise<void>): Promise<number> {
	const ctx = readContext(env);
	const refused = (why: string): number => {
		console.error(`Flywheel did not run this: ${why}`);
		return 126;
	};
	if (!ctx?.box) return refused("it cannot read which sandbox this run has");
	if (startsServer(line, ctx)) {
		await serve();
		return 0;
	}
	const box: Box = { ...ctx.box, read: [...ctx.box.read, ...savedOutputs(ctx), taskOutputs(ctx)] };
	const file = cwdFile(line, ctx);
	let argv: [string, ...string[]];
	try {
		furnish(box);
		if (file !== null) {
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			closeSync(openSync(file, "a", 0o600));
		}
		const start = existsSync(cwd) && shows(box, cwd) ? cwd : homeOf(ctx).path;
		argv = boxed(box, [SHELL, ...(SHELL.endsWith("bash") ? ["--norc", "--noprofile"] : []), "-c", line], start, file);
	} catch (error) {
		return refused(error instanceof Error ? error.message : String(error));
	}
	const child = Bun.spawn(argv, { cwd: existsSync(cwd) ? cwd : homeOf(ctx).path, env: { ...commandEnv(box, env), [ENV_SCRATCH]: scratchOf(ctx) }, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
	return child.exited;
}
