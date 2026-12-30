/** What `flywheel init` suggests and writes, as text. Reads no disk and calls no program. */
import { parseMachine, parseRepo, REPO_FILE, type RepoConfig } from "../intake/config.ts";
import type { Role } from "../kernel/fact.ts";
import { isMap, parseYaml } from "../intake/shape.ts";

export const SETUP_TITLE = "Set up Flywheel";
const GUIDES = "https://github.com/PruszynskiJakub/flywheel/blob/main";

/** What the dev decides about a repo. Everything else is a default until they write it down. */
export interface Answers {
	/** The default branch. */
	readonly base: string;
	readonly roles: Readonly<Record<Role, readonly string[]>>;
	readonly checks: readonly string[];
	readonly ci: boolean;
	readonly public: boolean;
}

/** What a JavaScript repo most likely wants checked. A story has a fresh clone, so the packages come first. */
export function suggestChecks(packageJson: string | null, files: readonly string[]): string[] {
	let scripts: Readonly<Record<string, unknown>> = {};
	try {
		const parsed: unknown = JSON.parse(packageJson ?? "{}");
		if (isMap(parsed) && isMap(parsed.scripts)) scripts = parsed.scripts;
	} catch {
		return [];
	}
	const has = (...names: string[]): boolean => names.some((name) => files.includes(name));
	const [install, run] = has("bun.lock", "bun.lockb")
		? ["bun install --frozen-lockfile", "bun run"]
		: has("pnpm-lock.yaml")
			? ["pnpm install --frozen-lockfile", "pnpm run"]
			: has("yarn.lock")
				? ["yarn install", "yarn run"]
				: [has("package-lock.json") ? "npm ci" : "npm install", "npm run"];
	// What `npm init` writes for "test" always fails.
	const known = (names: readonly string[]): string[] => names.filter((name) => typeof scripts[name] === "string" && !/no test specified/.test(scripts[name]));
	// Who has one called `check` runs the others through it.
	const [check] = known(["check"]);
	const found = check ? [check] : known(["typecheck", "lint", "test"]);
	return found.length > 0 ? [install, ...found.map((name) => `${run} ${name}`)] : [];
}

/** The reviewer prefers the others, so that it is another one than the builder. */
export const suggestRoles = (executors: readonly string[]): Answers["roles"] => ({ builder: executors, reviewer: [...executors].reverse() });

/** As a person would write it: in quotes only when YAML could take it for something else. */
const plain = (text: string): string => (/^[a-z][\w.-]*$/i.test(text) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(text) ? text : JSON.stringify(text));
const list = (texts: readonly string[]): string => `[${texts.join(", ")}]`;

/** `.agents/flywheel.yaml` with these answers. What is a default is left out, so that a later change of it reaches the repo. */
export function setupText({ base, roles, checks, ci, public: open }: Answers): string {
	const text = [
		"# How Flywheel works in this repo. It is read from the default branch.",
		...(base === "main" ? [] : [`base: ${plain(base)}`]),
		"roles:",
		`  builder: ${list(roles.builder.map(plain))}`,
		`  reviewer: ${list(roles.reviewer.map(plain))}`,
		`checks: ${list(checks.map((check) => JSON.stringify(check)))}`,
		...(ci ? [] : ["ci: false"]),
		...(open ? ["public: true"] : []),
		"",
	].join("\n");
	const read = parseRepo(text);
	if ("problems" in read) throw new Error(`These answers make no setup that Flywheel can read:\n${read.problems.join("\n")}`);
	const back: Answers = { base: read.ok.base, roles: read.ok.roles, checks: read.ok.checks, ci: read.ok.ci, public: read.ok.public };
	if (!Bun.deepEquals(back, { base, roles, checks, ci, public: open })) throw new Error("These answers do not come back the same from the setup file, so it is not used. Try simpler ones.");
	return text;
}

/** In a code span, whatever it holds. */
const code = (text: string): string => {
	const fence = "`".repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length)) + 1);
	return fence.length > 1 ? `${fence} ${text} ${fence}` : `\`${text}\``;
};

/** For the dev and for colleagues who have not heard of Flywheel. */
export function setupBody({ label, base, roles, checks, ci, public: open, members }: RepoConfig): string {
	const chain = (names: readonly string[]): string => names.map(code).join(", then ");
	return `[Flywheel](${GUIDES}/README.md) turns a GitHub issue with a spec into a reviewed pull request, with coding agents on a dev's machine.
**It starts to work in this repo once this PR is merged.** Until then it does nothing here.

This PR adds one file, \`${REPO_FILE}\`. What it says:

- **Builder:** ${chain(roles.builder)}. **Reviewer:** ${chain(roles.reviewer)}. The names are executors in the machine config of whoever runs Flywheel, the preferred first.
- **Checks:** ${checks.length > 0 ? `all of these must pass, in a fresh clone, before a builder may finish:\n${checks.map((check) => `  - ${code(check)}`).join("\n")}` : "none. A builder can finish with broken code."}
- **CI:** ${ci ? "a PR waits until CI is green." : "a PR does not wait for CI."}
- **Base:** PRs go to ${code(base)}.${open ? "\n- **Public:** this repo is public, and Flywheel may work here all the same. Its agents read what strangers write on an issue." : ""}${members.length > 0 ? `\n- **Members:** ${members.map(({ slug }) => code(slug)).join(", ")}.` : ""}

## The first story

1. Open an issue, and write a spec for it: \`.agents/specs/<issue>-<slug>/spec.md\`, pushed on the branch \`spec/<issue>-<slug>\`. [The guide to specs](${GUIDES}/docs/spec.md) has a template.
2. Put the label ${code(label)} on the issue.

## More settings

The file can say more, such as limits, rules, files that agents may not change, and \`members\` for a hub that holds the specs of several repos: see [the guide to configuration](${GUIDES}/docs/configuration.md). What agents can do on a machine is in [safety and limits](${GUIDES}/docs/safety.md).
`;
}

export interface Entry {
	readonly slug: string;
	readonly path: string;
}
const value = (text: string): string => (/^[a-z/][\w./-]*$/i.test(text) ? text : JSON.stringify(text));
export const entryLine = ({ slug, path }: Entry): string => `- { slug: ${value(slug)}, path: ${value(path)} }`;

const EXECUTORS = `executors:
  strong: { harness: claude, model: opus, thinking: high }
  fast: { harness: claude, model: sonnet, thinking: medium }
`;
/** The config of a machine that has none. */
export const newMachine = (entry: Entry): string => `# What this machine can run, and the repos it serves.\n${EXECUTORS}repos:\n  ${entryLine(entry)}\n`;

/**
 * The machine config with one more repo at the end of `repos`, and every other line as it was. Null for a file whose
 * shape is not known here: it is the dev's, and is never written on a guess.
 */
export function addRepo(text: string, entry: Entry): string | null {
	const old = parseYaml(text);
	if ("problems" in old || !isMap(old.ok)) return null;
	const next = insert(text, entry, "repos" in old.ok);
	if (next === null || "problems" in parseMachine(next)) return null;
	const back = parseYaml(next);
	const repos = Array.isArray(old.ok.repos) ? (old.ok.repos as unknown[]) : [];
	return "ok" in back && Bun.deepEquals(back.ok, { ...old.ok, repos: [...repos, { slug: entry.slug, path: entry.path }] }, true) ? next : null;
}

const indentOf = (line: string): number => /^ */.exec(line)?.[0].length ?? 0;

function insert(text: string, entry: Entry, listed: boolean): string | null {
	const end = text.includes("\r\n") ? "\r\n" : "\n";
	const lines = text.split(/\r?\n/);
	/** The file with one line more after this one, and its own line ends everywhere else. */
	const after = (at: number, line: string, changed?: string): string => {
		const kept = text.split("\n");
		if (changed !== undefined) kept[at] = `${changed}${kept[at]?.endsWith("\r") ? "\r" : ""}`;
		// The last line of a file may have no end.
		if (at === kept.length - 1) return `${kept.join("\n")}${end}${line}${end}`;
		kept.splice(at + 1, 0, end === "\r\n" ? `${line}\r` : line);
		return kept.join("\n");
	};
	if (!listed) return `${text}${text === "" || text.endsWith("\n") ? "" : end}repos:${end}  ${entryLine(entry)}${end}`;

	const starts = lines.flatMap((line, i) => (/^repos:/.test(line) ? [i] : []));
	const [at] = starts;
	if (at === undefined || starts.length > 1) return null;
	const head = /^repos:[ \t]*(\[[ \t]*\])?[ \t]*(#.*)?$/.exec(lines[at] as string);
	if (!head) return null;
	if (head[1]) return after(at, `  ${entryLine(entry)}`, (lines[at] as string).replace(/[ \t]*\[[ \t]*\]/, ""));

	/** The last line of the list, and how far its entries are indented. */
	let last = at;
	let indent: number | null = null;
	for (let i = at + 1; i < lines.length; i++) {
		const line = lines[i] as string;
		if (/^\s*(#.*)?$/.test(line)) continue;
		if (indent === null && /^ *- /.test(line)) indent = indentOf(line);
		const inside = indent !== null && (indentOf(line) > indent || (indentOf(line) === indent && /^ *- /.test(line)));
		if (!inside) break;
		last = i;
	}
	if (indent !== null) return after(last, `${" ".repeat(indent)}${entryLine(entry)}`);
	// Nothing in it yet but, perhaps, a remark.
	while (/^[ \t]+#/.test(lines[last + 1] ?? "")) last++;
	return after(last, `  ${entryLine(entry)}`);
}

/** The lines that differ, with a few around them. For a change in one place. */
export function diffText(before: string, after: string): string {
	const split = (text: string): string[] => text.replace(/\r?\n$/, "").split(/\r?\n/);
	const [a, b] = [split(before), split(after)];
	let same = 0;
	while (same < Math.min(a.length, b.length) && a[same] === b[same]) same++;
	let tail = 0;
	while (tail < Math.min(a.length, b.length) - same && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
	const context = 3;
	return [
		...b.slice(Math.max(0, same - context), same).map((line) => `  ${line}`),
		...a.slice(same, a.length - tail).map((line) => `- ${line}`),
		...b.slice(same, b.length - tail).map((line) => `+ ${line}`),
		...b.slice(b.length - tail, b.length - tail + context).map((line) => `  ${line}`),
	]
		.map((line) => line.trimEnd())
		.join("\n");
}
