/** What only the dev can say about a repo: from flags, or asked one line at a time. */
import { createInterface } from "node:readline";
import type { Role } from "../kernel/fact.ts";
import { type Answers, suggestRoles } from "./rules.ts";

export interface Asker {
	/** The line that the dev typed. Null: they left, with Ctrl-C or the end of the input. */
	ask(question: string): Promise<string | null>;
	say(text: string): void;
}

/** The dev left, or said no. Nothing has been changed at that point. */
export class Left extends Error {}
const LEFT = "Nothing was changed.";

/** The answers that were given as flags. */
export interface Flags {
	readonly checks?: readonly string[];
	readonly builder?: readonly string[];
	readonly reviewer?: readonly string[];
	readonly ci?: boolean;
	readonly public?: true;
	readonly yes?: true;
}

/** What the questions depend on. */
export interface Known {
	readonly slug: string;
	readonly base: string;
	readonly isPublic: boolean;
	readonly hasWorkflow: boolean;
	readonly suggested: readonly string[];
	/** The names in the machine config, in its order. */
	readonly executors: readonly string[];
}

export function terminal(input: NodeJS.ReadableStream = process.stdin, say: (text: string) => void = console.log): Asker & { close(): void } {
	const lines: string[] = [];
	let waiting: ((line: string | null) => void) | null = null;
	let over = false;
	// Lines as the terminal gives them: it does the editing, and Ctrl-C stays a signal.
	const reader = createInterface({ input, terminal: false });
	const give = (line: string | null): void => {
		const resolve = waiting;
		waiting = null;
		if (resolve) resolve(line);
		else if (line !== null) lines.push(line);
	};
	const leave = (): void => {
		over = true;
		give(null);
	};
	reader.on("line", give);
	reader.on("close", leave);
	const interrupted = (): void => {
		lines.length = 0;
		leave();
	};
	process.on("SIGINT", interrupted);
	return {
		ask(question) {
			process.stdout.write(question);
			const line = lines.shift();
			if (line !== undefined) return Promise.resolve(line);
			return over ? Promise.resolve(null) : new Promise((resolve) => (waiting = resolve));
		},
		say,
		close() {
			process.off("SIGINT", interrupted);
			reader.close();
		},
	};
}

async function line(asker: Asker, question: string): Promise<string> {
	const answer = await asker.ask(question);
	if (answer !== null) return answer.trim();
	asker.say("");
	throw new Left(LEFT);
}

async function yes(asker: Asker, question: string, byDefault: boolean): Promise<boolean> {
	for (;;) {
		const answer = (await line(asker, `${question} [${byDefault ? "Y/n" : "y/N"}] `)).toLowerCase();
		if (answer === "") return byDefault;
		if (answer === "y" || answer === "yes") return true;
		if (answer === "n" || answer === "no") return false;
		asker.say("Please answer y or n.");
	}
}

async function askChecks(asker: Asker, suggested: readonly string[]): Promise<readonly string[]> {
	for (;;) {
		asker.say(
			suggested.length > 0
				? `\nChecks: these must pass, in a fresh clone, before a builder may finish.\n${suggested.map((check) => `  ${check}`).join("\n")}\nEnter takes them. Or type your own, one command per line, and an empty line at the end. \`none\` means no checks.`
				: "\nChecks: which commands must pass, in a fresh clone, before a builder may finish? Your package.json suggests none.\nType one command per line, and an empty line at the end. `none` means no checks.",
		);
		const typed: string[] = [];
		let none = false;
		for (;;) {
			const command = await line(asker, "> ");
			none = command.toLowerCase() === "none";
			if (command === "" || none) break;
			typed.push(command);
		}
		if (typed.length > 0 && !none) return typed;
		if (suggested.length > 0 && !none) return suggested;
		if (await yes(asker, "Without checks a builder can finish with broken code. Go on without them?", false)) return [];
	}
}

/** Names from a text such as `opus, sonnet`. */
export const namesIn = (text: string): string[] => [...new Set(text.split(",").map((name) => name.trim()).filter(Boolean))];
export function unknownNames(names: readonly string[], executors: readonly string[]): string | null {
	const unknown = names.filter((name) => !executors.includes(name));
	return unknown.length > 0 ? `This machine has no executor ${unknown.map((name) => `\`${name}\``).join(" or ")}. It has: ${executors.join(", ")}.` : null;
}

async function askRole(asker: Asker, role: Role, executors: readonly string[], suggested: readonly string[]): Promise<readonly string[]> {
	const what = role === "builder" ? "Builder: which executors build, the preferred first?" : "Reviewer: which executors review what was built, the preferred first?";
	asker.say(`\n${what} There are: ${executors.join(", ")}.`);
	for (;;) {
		const names = namesIn(await line(asker, `[${suggested.join(", ")}] `));
		if (names.length === 0) return suggested;
		const wrong = unknownNames(names, executors);
		if (!wrong) return names;
		asker.say(wrong);
	}
}

/** What the setup of this repo says. `asker`: null without a terminal; then the suggestions count, but for what only the dev may choose. */
export async function answersFor(known: Known, flags: Flags, asker: Asker | null, say: (text: string) => void): Promise<Answers> {
	const { slug, base, isPublic, hasWorkflow, suggested, executors } = known;
	if (!asker) {
		const missing = [
			...(isPublic && !flags.public ? [`${slug} is public: strangers can write to the agents there, for example in comments on an issue. If Flywheel may work there anyway, add \`--public\`.`] : []),
			...(flags.checks === undefined && suggested.length === 0 ? ['No checks could be suggested, and without them a builder can finish with broken code. Add `--check "<command>"`, once for each command, or `--no-checks`.'] : []),
		];
		if (missing.length > 0) throw new Error(missing.join("\n"));
	}
	if (isPublic && !flags.public && asker) {
		asker.say(`\n${slug} is public: strangers can write to the agents there, for example in comments on an issue.`);
		if (!(await yes(asker, "May Flywheel work there anyway?", false))) throw new Left(LEFT);
	}
	const checks = flags.checks ?? (asker ? await askChecks(asker, suggested) : suggested);

	const roles = suggestRoles(executors);
	const choose = (role: Role): Promise<readonly string[]> | readonly string[] => flags[role] ?? (asker && executors.length > 1 ? askRole(asker, role, executors, roles[role]) : roles[role]);
	const builder = await choose("builder");
	const reviewer = await choose("reviewer");
	if (executors.length === 1) say(`\nThis machine has one executor, \`${executors[0]}\`, so the same model will build and review.`);

	const askCi = async (asker: Asker): Promise<boolean> => {
		asker.say("\nCI: the default branch has no workflow in .github/workflows/.");
		return yes(asker, "Should PRs wait for CI all the same?", false);
	};
	const ci = flags.ci ?? (hasWorkflow || (asker !== null && (await askCi(asker))));
	return { base, roles: { builder, reviewer }, checks, ci, public: isPublic };
}

/** The one yes for everything in the preview. */
export async function confirm(asker: Asker): Promise<void> {
	if (!(await yes(asker, "\nGo ahead?", true))) throw new Left(LEFT);
}
