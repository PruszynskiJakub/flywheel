/**
 * `flywheel mcp`: the agent's commands as tools, over stdio. Claude Code starts it outside the sandbox, so what it
 * writes about a run is out of reach of everything the agent runs. Each tool is a command of `commands.ts`.
 */
import type { Role } from "../kernel/fact.ts";
import { HELP_TOPICS } from "./help.ts";
import type { Reply } from "./commands.ts";
import { OUTCOMES, VERDICTS } from "./commands.ts";

interface Tool {
	readonly description: string;
	readonly role: Role | null;
	readonly properties: Readonly<Record<string, object>>;
	readonly required: readonly string[];
}

const text = (description: string): object => ({ type: "string", description });
const list = (description: string, items: object = { type: "object" }): object => ({ type: "array", description, items });

const TOOLS: Readonly<Record<string, Tool>> = {
	evidence: {
		role: "builder",
		description: "Record the verdict on one user story, with its proof. Recording a story again replaces its earlier verdict.",
		properties: {
			story: { type: "integer", description: "The story's number in the spec" },
			verdict: { type: "string", enum: VERDICTS },
			proof: text("What you did and what you saw. The first line is the summary."),
			repro: text("The exact steps. Required for a fail."),
			file: list("Paths of proof files. Every pass and fail needs at least one.", { type: "string" }),
		},
		required: ["story", "verdict", "proof"],
	},
	ask: { role: "builder", description: "Ask the dev one question. Then stop: this session resumes with the answer.", properties: { question: text("One question, your options, your recommendation") }, required: ["question"] },
	finish: {
		role: "builder",
		description: "End the run. It runs the repo's checks, so it may take minutes. When it refuses, it says everything that is left to fix.",
		properties: { outcome: { type: "string", enum: OUTCOMES }, summary: text("What changed, what is proven, what is not"), next: text('The next action for whoever continues; "none" when done') },
		required: ["outcome", "summary", "next"],
	},
	review: {
		role: "reviewer",
		description: "Submit the review and end the run. `help` with topic review has the details.",
		properties: {
			statuses: list("One for each finding that was open: { id, status: fixed|open|withdrawn, why }"),
			findings: list("New problems: { axis: spec|standards, severity: blocking|non-blocking, file, line, evidence, consequence, fix, label? }"),
			unverified: list("What you did not check, with why", { type: "string" }),
		},
		required: ["statuses", "findings", "unverified"],
	},
	friction: { role: null, description: "Note what cost you time: the process, the tools, the rules or the spec.", properties: { note: text("One line") }, required: ["note"] },
	help: { role: null, description: "The details of a topic.", properties: { topic: { type: "string", enum: HELP_TOPICS } }, required: ["topic"] },
};

/** The command line of a tool call. What is wrong with its values, the command says. */
export function commandOf(name: string, input: Readonly<Record<string, unknown>>): { readonly argv: readonly string[]; readonly stdin: string } {
	if (name === "help") return { argv: ["help", String(input.topic ?? "")], stdin: "" };
	if (name === "review") return { argv: ["review"], stdin: JSON.stringify(input) };
	const flags = Object.entries(input).flatMap(([flag, value]) => (Array.isArray(value) ? value : [value]).filter((one) => one !== undefined && one !== null).map((one) => `--${flag}=${typeof one === "string" ? one : JSON.stringify(one)}`));
	return { argv: [name, ...flags], stdin: "" };
}

interface Message {
	readonly id?: number | string | null;
	readonly method?: string;
	readonly params?: { readonly protocolVersion?: string; readonly name?: string; readonly arguments?: Readonly<Record<string, unknown>> };
}

const VERSION = "2025-06-18";

/** The answer to one message, or null when it asks for none. */
export async function answer(message: Message, role: Role | null, run: (argv: readonly string[], stdin: string) => Promise<Reply>): Promise<object | null> {
	const { id, method, params = {} } = message;
	if (id === undefined || id === null || method === undefined) return null;
	const result = (value: object): object => ({ jsonrpc: "2.0", id, result: value });
	const mine = Object.entries(TOOLS).filter(([, tool]) => tool.role === null || tool.role === role);
	switch (method) {
		case "initialize":
			return result({ protocolVersion: params.protocolVersion ?? VERSION, capabilities: { tools: {} }, serverInfo: { name: "flywheel", version: "1" } });
		case "ping":
			return result({});
		case "tools/list":
			return result({ tools: mine.map(([name, { description, properties, required }]) => ({ name, description, inputSchema: { type: "object", properties, required, additionalProperties: false } })) });
		case "tools/call": {
			if (!mine.some(([name]) => name === params.name)) return { jsonrpc: "2.0", id, error: { code: -32602, message: `there is no tool ${params.name}` } };
			const { argv, stdin } = commandOf(params.name as string, params.arguments ?? {});
			const { code, text } = await run(argv, stdin);
			return result({ content: [{ type: "text", text }], isError: code !== 0 });
		}
		default:
			return { jsonrpc: "2.0", id, error: { code: -32601, message: `there is no method ${method}` } };
	}
}

/** Until the other side closes. One call at a time: two at once could both end the run. */
export async function serve(role: Role | null, run: (argv: readonly string[], stdin: string) => Promise<Reply>): Promise<void> {
	for await (const line of console) {
		if (line.trim() === "") continue;
		let message: Message;
		try {
			message = JSON.parse(line) as Message;
		} catch {
			continue;
		}
		const said = await answer(message, role, run);
		if (said !== null) process.stdout.write(`${JSON.stringify(said)}\n`);
	}
}
