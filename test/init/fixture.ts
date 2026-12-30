/** `flywheel` as a process, on a machine and a GitHub that live in a temporary folder. Starts no agents and no watch. */
import { expect } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exec } from "../../src/exec.ts";
import { gitWith } from "../../src/git/git.ts";
import { parseRepo } from "../../src/intake/config.ts";
import type { GitHub } from "./gh.ts";

export const ORIGIN = "git@github.com:acme/app.git";
export const SETUP = ".agents/flywheel.yaml";
export const CLI = new URL("../../src/cli.ts", import.meta.url).pathname;

export const EXECUTORS = "executors:\n  opus: { model: opus }\n  sonnet: { model: sonnet }\n";
/** A setup file that fits a machine with these executors, or a new one. */
export const GOOD = "roles: { builder: [opus, strong], reviewer: [sonnet, fast] }\nchecks: [x]\n";

export interface Said {
	readonly code: number;
	/** What it printed, on both. */
	readonly text: string;
}

export async function machine({ base = "main", files = { "app.txt": "one\n" } as Record<string, string>, config = null as string | null } = {}) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "flywheel-init-")));
	process.on("exit", () => rmSync(root, { recursive: true, force: true }));
	const at = (...parts: string[]): string => join(root, ...parts);
	const write = (file: string, text: string): void => {
		mkdirSync(dirname(at(file)), { recursive: true });
		writeFileSync(at(file), text);
	};
	const [clone, mate, origin, home] = [at("clone"), at("mate"), at("github/acme/app.git"), at("home")];

	mkdirSync(at("bin"));
	copyFileSync(new URL("./gh.ts", import.meta.url).pathname, at("bin/gh"));
	chmodSync(at("bin/gh"), 0o755);
	const state = (): GitHub => JSON.parse(readFileSync(at("bin/github.json"), "utf8")) as GitHub;
	const change = (how: (github: GitHub) => void): void => {
		const now = state();
		how(now);
		write("bin/github.json", JSON.stringify(now));
	};
	write("bin/github.json", JSON.stringify({ signedIn: true, online: true, repo: { full_name: "acme/app", private: true, archived: false, default_branch: base, permissions: { push: true } }, labels: [], pulls: [], issues: [], comments: [], refuses: [], meanwhile: {}, writes: [] } satisfies GitHub));

	// The addresses are those of GitHub, and git itself leads them to the folder.
	write("user/.gitconfig", `[user]\n\tname = Dev\n\temail = dev@example.com\n[url "${at("github")}/"]\n\tinsteadOf = git@github.com:\n\tinsteadOf = https://github.com/\n\tinsteadOf = ssh://git@github.com/\n\tinsteadOf = work:\n`);
	const env: Record<string, string | undefined> = { ...process.env, HOME: at("user"), GIT_CONFIG_GLOBAL: at("user/.gitconfig"), GIT_CONFIG_NOSYSTEM: "1", FLYWHEEL_HOME: home, PATH: `${at("bin")}:${process.env.PATH}` };
	const git = gitWith((request) => exec({ ...request, env: { ...request.env, HOME: env.HOME, GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: "1" } }));

	mkdirSync(origin, { recursive: true });
	await git(origin, "init", "--quiet", "--bare", `--initial-branch=${base}`);
	/** What a colleague gets onto a branch of the origin. */
	async function push(branch: string, changed: Record<string, string>, from = `origin/${base}`): Promise<string> {
		if (!existsSync(mate)) await git(root, "clone", "--quiet", ORIGIN, mate);
		await git(mate, "fetch", "--quiet", "origin");
		if (await git.ask(mate, "rev-parse", "--verify", "--quiet", from)) await git(mate, "checkout", "--quiet", "-B", "work", from);
		for (const [file, text] of Object.entries(changed)) write(join("mate", file), text);
		await git(mate, "add", "--all");
		await git(mate, "commit", "--quiet", "--message", "a colleague's");
		await git(mate, "push", "--quiet", "--force", "origin", `HEAD:refs/heads/${branch}`);
		return git(mate, "rev-parse", "HEAD");
	}
	if (Object.keys(files).length > 0) await push(base, files);
	await git(root, "clone", "--quiet", ORIGIN, clone);
	if (config !== null) write("home/config.yaml", config);

	const flywheel = async (args: readonly string[], { cwd = clone, path = "", stdin = undefined as string | undefined, before = [] as string[] } = {}): Promise<Said> => {
		const { code, stdout, stderr } = await exec({ argv: [process.execPath, ...before, CLI, ...args], cwd, env: path ? { ...env, PATH: path } : env, ...(stdin === undefined ? {} : { stdin }) });
		return { code, text: `${stdout}${stderr}` };
	};
	/** As the command would see a dev at a terminal: no agent's sandbox can open a real one. */
	const typing = (stdin: string, ...args: string[]): Promise<Said> => {
		write("tty.ts", 'Object.defineProperty(process.stdin, "isTTY", { value: true });\n');
		return flywheel(["init", ...args], { stdin, before: ["--preload", at("tty.ts")] });
	};

	const branches = (cwd: string): Promise<string> => git(cwd, "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads");
	return {
		root,
		at,
		clone,
		origin,
		home,
		env,
		git,
		push,
		write,
		state,
		change,
		flywheel,
		init: (...args: string[]) => flywheel(["init", ...args]),
		typing,
		config: () => readFileSync(join(home, "config.yaml"), "utf8"),
		/** The setup file that the PR brings. */
		async setup() {
			const parsed = parseRepo(await git(origin, "show", `flywheel-setup:${SETUP}`));
			if ("problems" in parsed) throw new Error(parsed.problems.join("\n"));
			return parsed.ok;
		},
		/** Everything that a command which stops must leave as it was. */
		async all(): Promise<string> {
			const { writes, labels, pulls } = state();
			const files = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => !file.startsWith(".git/")).sort() : []);
			return JSON.stringify([writes, labels, pulls, await branches(origin), await branches(clone), await git(clone, "status", "--porcelain=v2", "--branch"), files(home), existsSync(join(home, "config.yaml")) && readFileSync(join(home, "config.yaml"), "utf8"), files(clone)]);
		},
	};
}
export type Fake = Awaited<ReturnType<typeof machine>>;

export const PACKAGE = { "package.json": JSON.stringify({ scripts: { check: "exit 1", test: "exit 1" } }), "bun.lock": "" };
export const entryOf = (it: Fake): string => `- { slug: acme/app, path: ${it.clone} }`;
/** It stops, says this, and leaves everything as it was. */
export async function stops(it: Fake, args: readonly string[], ...parts: readonly string[]): Promise<string> {
	const before = await it.all();
	const { code, text } = await it.init(...args);
	for (const part of parts) expect(text).toContain(part);
	expect(code).toBe(1);
	expect(await it.all()).toBe(before);
	return text;
}
export const openPulls = (it: Fake) => it.state().pulls.filter(({ state }) => state === "open");
