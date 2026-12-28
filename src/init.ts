/** `flywheel init`: the two configs and the label, for whoever starts. It never overwrites a file, commits or pushes. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Api } from "./forge/api.ts";
import type { Git } from "./git/git.ts";
import { loadMachine, machineFile, parseRepo, REPO_FILE, rolesOf } from "./intake/config.ts";

const LABEL = "flywheel";
const EXECUTORS = `executors:
  strong: { harness: claude, model: opus, thinking: high }
  fast: { harness: claude, model: sonnet, thinking: medium }
`;

export interface InitDeps {
	readonly home: string;
	readonly cwd: string;
	readonly git: Git;
	readonly api: Api;
	/** Commands that must pass before a builder may finish. None: they are guessed from package.json. */
	readonly checks: readonly string[];
}

/** `owner/name` at the end of a remote's address, whichever way it is written. */
export const slugOf = (origin: string): string | null => /[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(origin)?.[1] ?? null;

/** What a JavaScript repo most likely wants checked. A story has a fresh clone, so the packages come first. */
export function guessChecks(root: string): string[] {
	const file = join(root, "package.json");
	if (!existsSync(file)) return [];
	let scripts: Readonly<Record<string, unknown>>;
	try {
		scripts = (JSON.parse(readFileSync(file, "utf8")) as { scripts?: Record<string, unknown> }).scripts ?? {};
	} catch {
		return [];
	}
	const has = (...names: string[]): boolean => names.some((name) => existsSync(join(root, name)));
	const [install, run] = has("bun.lock", "bun.lockb")
		? ["bun install --frozen-lockfile", "bun run"]
		: has("pnpm-lock.yaml")
			? ["pnpm install --frozen-lockfile", "pnpm run"]
			: has("yarn.lock")
				? ["yarn install", "yarn run"]
				: [has("package-lock.json") ? "npm ci" : "npm install", "npm run"];
	// What `npm init` writes for "test" always fails.
	const known = ["typecheck", "lint", "test"].filter((name) => typeof scripts[name] === "string" && !/no test specified/.test(scripts[name]));
	return known.length > 0 ? [install, ...known.map((name) => `${run} ${name}`)] : [];
}

const list = (texts: readonly string[]): string => (texts.length === 0 ? " []" : texts.map((text) => `\n  - ${JSON.stringify(text)}`).join(""));

/** Sets up what is missing. Returns what it did, and what is left for the dev. */
export async function init({ home, cwd, git, api, checks }: InitDeps): Promise<string> {
	const root = await git(cwd, "rev-parse", "--show-toplevel").catch(() => {
		throw new Error("This is no git repository. Run `flywheel init` in your clone of the repo.");
	});
	const origin = await git(root, "config", "--get", "remote.origin.url").catch(() => "");
	const named = slugOf(origin);
	if (!named) throw new Error("This repo has no `origin` on GitHub.");
	// Before anything is written, so that a login that is missing leaves nothing half done.
	const repo = await api<{ full_name: string; private: boolean; default_branch: string }>("GET", `repos/${named}`);

	const done: string[] = [];
	const left: string[] = [];
	const entry = `  - { slug: ${JSON.stringify(repo.full_name)}, path: ${JSON.stringify(root)} }`;
	const file = machineFile(home);
	if (!existsSync(file)) {
		mkdirSync(home, { recursive: true });
		writeFileSync(file, `# What this machine can run, and the repos it serves.\n${EXECUTORS}repos:\n${entry}\n`);
		done.push(`wrote ${file}`);
	}
	const machine = loadMachine(home);
	if ("problems" in machine) throw new Error(machine.problems.join("\n"));
	if (!machine.ok.repos.some(({ slug }) => slug.toLowerCase() === repo.full_name.toLowerCase())) left.push(`Add this line under \`repos:\` in ${file}:\n\n${entry}`);

	const config = join(root, REPO_FILE);
	let label = LABEL;
	if (existsSync(config)) {
		const parsed = parseRepo(readFileSync(config, "utf8"));
		if ("problems" in parsed) throw new Error(parsed.problems.map((problem) => `${REPO_FILE}: ${problem}`).join("\n"));
		label = parsed.ok.label;
		done.push(`left ${REPO_FILE} as it is`);
		// Who set the repo up may call their executors something else.
		if ("problems" in rolesOf(parsed.ok, machine.ok)) {
			const names = [...new Set([...parsed.ok.roles.builder, ...parsed.ok.roles.reviewer])];
			left.push(`This repo asks for executors that your machine does not have. Under \`executors:\` in ${file}, define at least one for each role (builder: ${parsed.ok.roles.builder.join(" or ")}; reviewer: ${parsed.ok.roles.reviewer.join(" or ")}), for example:\n\n  ${names[0]}: { harness: claude, model: opus, thinking: high }`);
		}
	} else {
		const names = Object.entries(machine.ok.executors).flatMap(([name, executor]) => (executor ? [name] : []));
		if (names.length === 0) throw new Error(`${file} names no executor that can be used`);
		const commands = checks.length > 0 ? checks : guessChecks(root);
		mkdirSync(dirname(config), { recursive: true });
		writeFileSync(
			config,
			`# How Flywheel works in this repo. It is read from the base branch on GitHub, so push it there.
label: ${LABEL}
base: ${JSON.stringify(repo.default_branch)}
# Names of executors in ~/.flywheel/config.yaml, the preferred first.
roles:
  builder: ${JSON.stringify(names)}
  reviewer: ${JSON.stringify([...names].reverse())}
# All of them must pass, in a fresh clone, before a builder may finish.
checks:${list(commands)}
# Whether a PR waits for CI. Set it to false in a repo without CI.
ci: true
${repo.private ? "" : "# This repo is public, and agents read what anyone writes on an issue. Nothing starts until you allow that.\npublic: false\n"}`,
		);
		done.push(`wrote ${REPO_FILE}`);
		left.push(
			commands.length > 0
				? `Look at the checks in ${REPO_FILE}: ${commands.map((command) => `\`${command}\``).join(", ")}.`
				: `Name the commands that prove the code works, under \`checks\` in ${REPO_FILE}. Without them a builder can finish with broken code.`,
			"If the repo has no CI, set `ci: false` there.",
			...(repo.private ? [] : ["The repo is public: set `public: true` there if agents may read what strangers write on its issues."]),
			`Commit ${REPO_FILE} and get it onto \`${repo.default_branch}\` on GitHub. Flywheel reads it only there.`,
		);
	}

	const labels = await api.all<{ name: string }>(`repos/${repo.full_name}/labels`);
	if (labels.some(({ name }) => name.toLowerCase() === label.toLowerCase())) done.push(`the label \`${label}\` is there`);
	else {
		try {
			await api("POST", `repos/${repo.full_name}/labels`, { name: label, description: "Flywheel works on this", color: "0e8a16" });
			done.push(`made the label \`${label}\` on GitHub`);
		} catch (error) {
			left.push(`Make the label \`${label}\` on GitHub. It could not be made: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	left.push("Run `flywheel doctor`, and then `flywheel watch`.");
	return `${repo.full_name}\n${done.map((text) => `  ${text}`).join("\n")}\n\nLeft for you:\n${left.map((text, i) => `${i + 1}. ${text}`).join("\n")}`;
}
