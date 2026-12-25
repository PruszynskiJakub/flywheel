import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exec } from "../../src/exec.ts";
import { gitWith } from "../../src/git/git.ts";
import type { Site, Workspace } from "../../src/git/workspace.ts";

export const git = gitWith(exec);

export const write = (root: string, file: string, text: string): void => {
	mkdirSync(dirname(join(root, file)), { recursive: true });
	writeFileSync(join(root, file), text);
};

export async function commitAll(cwd: string, message: string): Promise<string> {
	await git(cwd, "add", "--all");
	await git(cwd, "commit", "--message", message);
	return git(cwd, "rev-parse", "HEAD");
}

export const OWN = ["spec/handoffs.md", "spec/review.md"];

/** Gone when the test process ends, however it ends short of being killed. */
function tempDir(): string {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "flywheel-git-")));
	process.on("exit", () => rmSync(root, { recursive: true, force: true }));
	return root;
}
const at = (root: string, kind: "origin" | "clone" | "mate", name: string): string => join(root, kind, name);

async function build(names: readonly string[]): Promise<string> {
	const root = tempDir();
	for (const name of names) {
		mkdirSync(at(root, "origin", name), { recursive: true });
		await git(at(root, "origin", name), "init", "--quiet", "--bare", "--initial-branch=main");
		for (const kind of ["mate", "clone"] as const) {
			mkdirSync(join(root, kind), { recursive: true });
			await git(root, "clone", "--quiet", at(root, "origin", name), at(root, kind, name));
			await git(at(root, kind, name), "config", "user.name", "Test");
			await git(at(root, kind, name), "config", "user.email", "test@example.com");
			if (kind === "mate") {
				write(at(root, kind, name), "app.txt", "one\n");
				await commitAll(at(root, kind, name), "first");
				await git(at(root, kind, name), "push", "--quiet", "origin", "HEAD:main");
			}
		}
	}
	return root;
}

/** Building the repos takes most of a second, so each set is built once and every test gets its own copy. */
const templates = new Map<string, Promise<string>>();

/** Real repos in a temp folder: for each name a bare origin, a clone as Flywheel uses it, and a teammate's. */
export async function realRepos(names: readonly string[], reads: readonly string[] = []) {
	const all = [...names, ...reads];
	const key = all.join();
	const building = templates.get(key) ?? build(all);
	templates.set(key, building);
	const template = await building;
	const root = tempDir();
	cpSync(template, root, { recursive: true });
	for (const name of all) {
		for (const kind of ["mate", "clone"] as const) {
			const config = join(at(root, kind, name), ".git", "config");
			writeFileSync(config, readFileSync(config, "utf8").replaceAll(template, root));
		}
	}
	return fixture(root, names, reads);
}

function fixture(root: string, names: readonly string[], reads: readonly string[]) {
	const inRoot = (kind: "origin" | "clone" | "mate", name: string): string => at(root, kind, name);
	const site = (name: string, writable: boolean): Site => ({ name, clone: inRoot("clone", name), origin: null, wall: null, base: "main", writable, own: name === "home" ? OWN : [] });
	const ws: Workspace = { dir: join(root, "stories", "1-login"), branch: "flywheel/1-login", sites: [...names.map((n) => site(n, true)), ...reads.map((n) => site(n, false))] };
	return {
		root,
		at: inRoot,
		ws,
		/** A teammate changes main on origin. */
		async mateCommits(name: string, file: string, text: string): Promise<void> {
			const mate = inRoot("mate", name);
			await git(mate, "fetch", "--quiet", "origin");
			await git(mate, "checkout", "--quiet", "-B", "main", "origin/main");
			write(mate, file, text);
			await commitAll(mate, `mate changes ${file}`);
			await git(mate, "push", "--quiet", "origin", "main");
		},
		/** What merging the PR does: the story branch goes into main on origin. */
		async mergePr(name: string): Promise<void> {
			const mate = inRoot("mate", name);
			await git(mate, "fetch", "--quiet", "origin");
			await git(mate, "checkout", "--quiet", "-B", "main", "origin/main");
			await git(mate, "merge", "--quiet", "--no-edit", `origin/${ws.branch}`);
			await git(mate, "push", "--quiet", "origin", "main");
		},
		show: (name: string, ref: string, file: string) => git(inRoot("origin", name), "show", `${ref}:${file}`),
	};
}
