import { join } from "node:path";
import { taskOutputs } from "../agent/shell.ts";
import { type Executor, type FromRepos, type Launch, PACKAGE, SERVER, shellJoin } from "./claude.ts";
import { ENV_SCRATCH, RUN, type RunContext, scratchOf } from "./context.ts";
import { SHELL } from "./sandbox.ts";

/** What the extension (`pi-extension.ts`) reads from the run's folder. */
export interface PiRun {
	readonly bin: string;
	/** What runs a command line in the sandbox. Null: the run has none. */
	readonly box: string | null;
	/** As in pi's `mcp.json`. */
	readonly servers: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
/** pi runs a value that starts with `!` as a command, outside the sandbox. To Claude Code it is a text like any other. */
const plain = (value: unknown): Record<string, string> => Object.fromEntries(Object.entries(isMap(value) ? value : {}).flatMap(([name, text]) => (typeof text === "string" && !text.startsWith("!") ? [[name, text]] : [])));

/** The servers of the repos' `.mcp.json`, with those that are programs put in the sandbox. */
function serversOf(mcp: FromRepos["mcp"], box: string | null): Record<string, Record<string, unknown>> {
	const out: Record<string, Record<string, unknown>> = {};
	for (const text of Object.values(mcp)) {
		let servers: unknown;
		try {
			servers = (JSON.parse(text) as { mcpServers?: unknown }).mcpServers;
		} catch {
			continue;
		}
		for (const [name, server] of Object.entries(isMap(servers) ? servers : {})) {
			const at = name.replace(/[^\w-]/g, "_");
			if (at === SERVER || at in out || !isMap(server)) continue;
			if (typeof server.command === "string") {
				const argv = [server.command, ...texts(server.args)];
				out[at] = { command: box ?? argv[0], args: box ? [shellJoin(argv)] : argv.slice(1), env: plain(server.env) };
			} else if (typeof server.url === "string") out[at] = { url: server.url, headers: plain(server.headers) };
		}
	}
	return out;
}

const toolsOf = (server: string): string => `mcp__${server.replaceAll("-", "_")}__*`;

/** The dev's own extensions, skills and prompts stay off, whatever `personal` says. pi has no switch for its `settings.json`. */
export function pi(ctx: RunContext, executor: Executor, repos: FromRepos): Launch {
	const box = ctx.box ? join(ctx.runDir, RUN.shell) : null;
	const run: PiRun = { bin: join(ctx.runDir, RUN.bin), box, servers: serversOf(repos.mcp, box) };
	return {
		argv: [
			executor.bin ?? "pi",
			"-p",
			...["--model", executor.model],
			...["--thinking", executor.effort],
			// Goes on with the session when there is one.
			...["--session-id", ctx.sessionId],
			...["--append-system-prompt", join(ctx.runDir, RUN.system)],
			...["--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-approve"],
			...["--extension", "builtin:mcp", "--extension", join(PACKAGE, "src/run/pi-extension.ts")],
			...["--tools", ["read", "bash", "edit", "write", "grep", "find", "ls", ...[SERVER, ...Object.keys(run.servers)].map(toolsOf)].join()],
		],
		files: { [RUN.pi]: `${JSON.stringify(run, null, "\t")}\n` },
		env: {
			[ENV_SCRATCH]: scratchOf(ctx),
			PI_SKIP_VERSION_CHECK: "1",
			// It keeps long results in its folder for temporary files, and tells the agent to read them there.
			...(ctx.box ? { TMPDIR: taskOutputs(ctx), SHELL } : {}),
		},
	};
}
