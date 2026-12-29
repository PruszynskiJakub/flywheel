/**
 * What holds an agent in pi: loaded by pi itself, in its process. The guard judges every tool call, commands run in the
 * sandbox, and Flywheel's tools are there. When this file cannot be loaded, pi does not start. When a handler
 * fails, pi refuses the call. It imports nothing of Flywheel's, as pi runs it with Node.
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createBashTool } from "@earendil-works/pi-coding-agent";
import type { PiRun } from "./pi.ts";

type Input = Record<string, unknown>;
interface Part {
	readonly type: string;
	readonly text?: string;
	readonly name?: string;
	readonly arguments?: Input;
}
interface Message {
	readonly role: string;
	readonly content: readonly Part[];
	readonly model?: string;
	readonly usage?: object;
	readonly stopReason?: string;
	readonly errorMessage?: string;
}
interface Events {
	tool_call: { readonly toolName: string; readonly input: Input };
	tool_result: { readonly toolName: string; readonly content: readonly Part[]; readonly structuredContent?: unknown };
	message_end: { readonly message: Message };
	session_shutdown: object;
}
interface Pi {
	on<E extends keyof Events>(event: E, handler: (event: Events[E]) => unknown): void;
	registerTool(tool: object): void;
	registerMcpServer(name: string, config: object): void;
}

/** What the guard calls pi's tools: by the names of Claude Code's. */
const NAMES: Readonly<Record<string, string>> = { bash: "Bash", read: "Read", edit: "Edit", write: "Write", grep: "Grep", find: "Glob", ls: "LS" };
const ONE_FILE = new Set(["read", "edit", "write"]);

/** The path that pi would open, so that the guard judges that one. */
export function pathOf(path: string, cwd: string): string {
	const said = path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ").replace(/^@/, "");
	return said.startsWith("file://") ? fileURLToPath(said) : resolve(cwd, said.replace(/^~(?=$|\/)/, homedir()));
}

/** The call as the guard knows it. Null: a tool that no agent was given. */
export function callOf(tool: string, input: Input, cwd: string, servers: readonly string[]): { readonly tool_name: string; readonly tool_input: Input; readonly cwd: string } | null {
	if (servers.some((server) => tool.startsWith(`mcp__${server.replaceAll("-", "_")}__`))) return { tool_name: tool, tool_input: input, cwd };
	const name = NAMES[tool];
	if (name === undefined) return null;
	const { path, ...rest } = input;
	return { tool_name: name, tool_input: path === undefined ? rest : { ...rest, [ONE_FILE.has(tool) ? "file_path" : "path"]: path }, cwd };
}

const quoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;

function hook(bin: string, event: string, stdin: string): Promise<string> {
	return new Promise((done, failed) => {
		const child = spawn(bin, ["hook", event], { stdio: ["pipe", "pipe", "ignore"], timeout: 60_000 });
		let out = "";
		child.stdout.on("data", (data) => (out += data));
		child.stdin.on("error", () => {});
		child.on("error", failed);
		child.on("close", (code) => (code === 0 ? done(out.trim()) : failed(new Error("Flywheel's guard failed on this call, so it is denied."))));
		child.stdin.end(stdin);
	});
}
const answerOf = (out: string): { readonly permissionDecision?: string; readonly permissionDecisionReason?: string; readonly additionalContext?: string } => (out === "" ? {} : JSON.parse(out).hookSpecificOutput);

export default function flywheel(pi: Pi): void {
	const runDir = process.env.FLYWHEEL_RUN_DIR as string;
	const { bin, box, servers } = JSON.parse(readFileSync(join(runDir, "pi.json"), "utf8")) as PiRun;
	const cwd = process.cwd();

	// Said to the model at once: without `finish` or `review` a run comes to nothing. `finish` runs the checks.
	const known = { flywheel: { command: bin, args: ["mcp"], env: { FLYWHEEL_RUN_DIR: runDir } }, ...servers };
	for (const [name, server] of Object.entries(known)) pi.registerMcpServer(name, { ...server, exposure: "direct", timeout: 2 * 60 * 60 });

	if (box !== null) pi.registerTool(createBashTool(cwd, { spawnHook: (spawned) => ({ ...spawned, command: `exec ${quoted(box)} ${quoted(spawned.command)}` }) }));

	pi.on("tool_call", async ({ toolName, input }) => {
		if (toolName in NAMES && typeof input.path === "string") {
			input.path = pathOf(input.path, cwd);
			// pi would look for a file with a similar name, which the guard has not seen.
			if (toolName === "read" && !existsSync(input.path as string)) return { block: true, reason: `there is no ${input.path}` };
		}
		const call = callOf(toolName, input, cwd, Object.keys(known));
		if (call === null) return { block: true, reason: `Flywheel gives you no tool ${toolName}.` };
		const { permissionDecision, permissionDecisionReason } = answerOf(await hook(bin, "pre-tool-use", JSON.stringify(call)));
		return permissionDecision === "deny" ? { block: true, reason: permissionDecisionReason } : undefined;
	});
	pi.on("tool_result", async ({ toolName, content, structuredContent }) => {
		const { additionalContext } = await hook(bin, "post-tool-use", JSON.stringify({ tool_name: toolName })).then(answerOf).catch(() => answerOf(""));
		return additionalContext ? { content: [...content, { type: "text", text: additionalContext }], structuredContent } : undefined;
	});

	// The log in the form Claude Code gives it, so that whoever reads it needs to know one. pi's own stream repeats a command's whole output with each new line.
	const log = (event: object): void => appendFileSync(join(runDir, "agent.log"), `${JSON.stringify(event)}\n`);
	let last: Message | null = null;
	pi.on("message_end", ({ message }) => {
		if (message.role !== "assistant") return;
		last = message;
		const content = message.content.flatMap((part): object[] => (part.type === "text" ? [{ type: "text", text: part.text }] : part.type === "toolCall" ? [{ type: "tool_use", name: part.name, input: part.arguments }] : []));
		log({ type: "assistant", message: { model: message.model, content, usage: message.usage } });
	});
	pi.on("session_shutdown", () => {
		if (last) log({ type: "result", is_error: last.stopReason !== "stop", result: last.errorMessage ?? last.content.map((part) => part.text ?? "").join("") });
	});
}
