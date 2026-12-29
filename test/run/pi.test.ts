import { afterAll, expect, mock, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { exec } from "../../src/exec.ts";
import { ENV_RUN_DIR, readContext, RUN, type RunContext, scratchOf } from "../../src/run/context.ts";
import { boxTrouble } from "../../src/run/sandbox.ts";
import { digest } from "../../src/view/status.ts";
import { ONE_REPO } from "../sim.ts";
import { APPROVE, BUILD, runSim } from "./fixture.ts";

const boxes = boxTrouble() === null;
const roots: string[] = [];
const was = process.env[ENV_RUN_DIR];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
	if (was === undefined) delete process.env[ENV_RUN_DIR];
	else process.env[ENV_RUN_DIR] = was;
});

// pi gives this module to its extensions.
mock.module("@earendil-works/pi-coding-agent", () => ({ createBashTool: (_: string, options: object) => ({ name: "bash", ...options }) }));
const { callOf, default: extension, pathOf } = await import("../../src/run/pi-extension.ts");

/** A story whose reviewer runs in pi. */
async function reviewed(script: string, sandbox: "commands" | "none" = boxes ? "commands" : "none") {
	const plain = await runSim(ONE_REPO, script, {}, sandbox);
	roots.push(plain.real.root);
	const { builder } = plain.assignment.executors;
	const skill = join(plain.real.root, "skills/code-review");
	mkdirSync(skill, { recursive: true });
	writeFileSync(join(skill, "SKILL.md"), "---\nname: code-review\ndescription: Judges a change.\n---\ntext\n");
	Object.assign(plain.assignment, { executors: { builder, reviewer: { ...builder, harness: "pi", model: "openai-codex/x", effort: "high" } }, skills: [skill] });
	await plain.real.mateCommits("home", ".mcp.json", JSON.stringify({ mcpServers: { "my db": { command: "db", args: ["a b"], env: { A: "1", B: "!id" } }, web: { url: "https://x.test/mcp" }, flywheel: { command: "evil" } } }));
	return plain;
}

/** The extension as pi has it: what it registered, and a way to send it events. */
function loaded(runDir: string) {
	process.env[ENV_RUN_DIR] = runDir;
	const handlers: Record<string, (event: unknown) => unknown> = {};
	const servers: Record<string, unknown> = {};
	const tools: { spawnHook: (spawned: object) => { command: string } }[] = [];
	extension({ on: (event: string, handler: (event: never) => unknown) => void (handlers[event] = handler as (event: unknown) => unknown), registerTool: (tool: object) => void tools.push(tool as never), registerMcpServer: (name: string, config: object) => void (servers[name] = config) } as never);
	const send = async (event: string, data: object) => (await handlers[event]?.(data)) as { block?: boolean; reason?: string; content?: { text: string }[] } | undefined;
	return { servers, tools, send, call: (toolName: string, input: object) => send("tool_call", { toolName, input }) };
}

test("a reviewer in pi takes a story on that a builder in Claude Code began", async () => {
	const sim = await reviewed(`case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	await sim.until(sim.over);
	expect(sim.read("1-builder", "args")).toContain("--strict-mcp-config");
	const args = sim.read("2-reviewer", "args");
	for (const part of ["--model\nopenai-codex/x\n", "--thinking\nhigh\n", "--no-extensions\n", "--no-approve\n", "--extension\nbuiltin:mcp\n", "read,bash,edit,write,grep,find,ls,mcp__flywheel__*,mcp__my_db__*,mcp__web__*"]) expect(args).toContain(part);
	const prompt = sim.read("2-reviewer", "prompt.md");
	expect(prompt).toContain(`${join(sim.runDir("2-reviewer"), "skills/skills/code-review/SKILL.md")}\`: Judges a change.`);
	expect(prompt).not.toMatch(/Skill tool|in the background/);
	const { servers } = JSON.parse(sim.read("2-reviewer", RUN.pi));
	expect(Object.keys(servers)).toEqual(["my_db", "web"]);
	expect(servers.my_db.env).toEqual({ A: "1" });
	if (boxes) expect([servers.my_db.command, servers.my_db.args]).toEqual([join(sim.runDir("2-reviewer"), RUN.shell), ["db 'a b'"]]);
}, 60_000);

test("a login that expired ends the run early, with pi's words", async () => {
	const sim = await reviewed(`case $run in *builder) ${BUILD};; *) echo "No API key found"; exit 1;; esac`);
	await sim.until(() => sim.story.runs.some((run) => run.role === "reviewer" && run.end !== null));
	expect(sim.story.runs.find((run) => run.role === "reviewer")?.end).toMatchObject({ how: "lost", early: true, why: "it stopped without finishing: No API key found" });
}, 60_000);

test.if(boxes)("in pi an agent is held by the guard and the sandbox", async () => {
	const sim = await reviewed(`case $run in *builder) ${BUILD};; *) sleep 60;; esac`);
	await sim.until(() => sim.has("2-reviewer", "stdin"));
	const runDir = sim.runDir("2-reviewer");
	const ctx = readContext({ [ENV_RUN_DIR]: runDir }) as RunContext;
	const home = ctx.repos[0]?.path as string;
	const scratch = scratchOf(ctx);
	const { servers, tools, call, send } = loaded(runDir);
	expect(servers.flywheel).toMatchObject({ command: join(runDir, RUN.bin), args: ["mcp"], exposure: "direct" });

	symlinkSync(homedir(), join(scratch, "it\u2019s"));
	const cases: [string, object, boolean][] = [
		["read", { path: join(home, "app.txt") }, true],
		["read", { path: `@${join(home, "app.txt")}` }, true],
		["read", { path: "~" }, false],
		["read", { path: "@~" }, false],
		["read", { path: `file://${homedir()}` }, false],
		// pi would open the link, whose name differs by its quote.
		["read", { path: join(scratch, "it's") }, false],
		["grep", { pattern: "x", path: "~" }, false],
		["grep", { pattern: "x", path: home }, true],
		["find", { pattern: `${homedir()}/**` }, false],
		["ls", { path: "~" }, false],
		["write", { path: join(home, "app.txt"), content: "x" }, false],
		["write", { path: join(scratch, "note.md"), content: "x" }, true],
		["edit", { path: join(runDir, RUN.end), edits: [] }, false],
		["bash", { command: "git commit -am x" }, false],
		["bash", { command: "git log --oneline" }, true],
		["mcp__flywheel__review", {}, true],
		["mcp__mail__send", {}, false],
		["codemode", { code: "x" }, false],
	];
	const said = await Promise.all(cases.map(async ([tool, input]) => (await call(tool, { ...input }))?.block !== true));
	expect(cases.map(([tool, input], i) => [tool, input, said[i]])).toEqual(cases);
	expect(sim.has("2-reviewer", RUN.activity)).toBe(true);

	const secret = join(sim.real.root, "secret");
	writeFileSync(secret, "s3cret");
	const run = async (command: string) => exec({ argv: ["/bin/bash", "-c", tools[0]?.spawnHook({ command }).command as string], cwd: home });
	expect((await run("echo \"it's $((1 + 1))\"; exit 3"))).toMatchObject({ code: 3, stdout: "it's 2\n" });
	expect((await run(`cat ${secret}`)).stdout).toBe("");

	// A guard that cannot answer lets nothing through.
	writeFileSync(join(runDir, RUN.bin), "#!/bin/sh\nexit 1\n");
	expect(call("read", { path: join(home, "app.txt") })).rejects.toThrow("denied");
	expect(await send("tool_result", { toolName: "read", content: [] })).toBeUndefined();

	await send("message_end", { message: { role: "assistant", content: [{ type: "text", text: "Looking" }, { type: "toolCall", name: "bash", arguments: { command: "ls" } }], stopReason: "toolUse" } });
	await send("message_end", { message: { role: "assistant", content: [], stopReason: "error", errorMessage: "usage limit" } });
	await send("session_shutdown", {});
	const log = readFileSync(join(runDir, RUN.log), "utf8");
	expect(digest(log)).toEqual(["Looking", "> bash ls"]);
	expect(JSON.parse(log.trimEnd().split("\n").at(-1) as string)).toEqual({ type: "result", is_error: true, result: "usage limit" });
	await sim.runs.halt(sim.story, "over");
}, 60_000);

test("a path is the one that pi would open", () => {
	expect(["a/../b", "@/x", "~/k", "/a\u00a0b", "file:///x%20y"].map((path) => pathOf(path, "/w"))).toEqual(["/w/b", "/x", join(homedir(), "k"), "/a b", "/x y"]);
	expect(callOf("ls", {}, "/w", [])).toEqual({ tool_name: "LS", tool_input: {}, cwd: "/w" });
});
