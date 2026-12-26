import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathOf, workspaces } from "../../src/git/workspace.ts";
import { commitAll, git, realRepos, write } from "./repos.ts";

const w = workspaces(git);
let repos: Awaited<ReturnType<typeof realRepos>>;
beforeEach(async () => void (repos = await realRepos(["home", "api"], ["guide"])));
afterEach(() => rmSync(repos.root, { recursive: true, force: true }));
const home = () => pathOf(repos.ws, "home");
const head = (cwd: string) => git(cwd, "rev-parse", "HEAD");
const twice = async <T>(operation: () => Promise<T>): Promise<T> => {
	await operation();
	return operation();
};

describe("prepare", () => {
	test("puts writable repos on the story branch and references at their base", async () => {
		await twice(() => w.prepare(repos.ws));
		expect(await git(home(), "branch", "--show-current")).toBe("flywheel/1-login");
		expect(await git(pathOf(repos.ws, "api"), "branch", "--show-current")).toBe("flywheel/1-login");
		expect(await git(pathOf(repos.ws, "guide"), "branch", "--show-current")).toBe("");
		expect(await git(repos.at("clone", "home"), "branch", "--show-current")).toBe("main");
	});

	test("keeps work that is not committed", async () => {
		await w.prepare(repos.ws);
		write(home(), "app.txt", "half done\n");
		await w.prepare(repos.ws);
		expect(readFileSync(join(home(), "app.txt"), "utf8")).toBe("half done\n");
	});

	test("brings back commits that were never pushed after the folder is gone, once they were collected", async () => {
		await w.prepare(repos.ws);
		write(home(), "new.txt", "work\n");
		const sha = await commitAll(home(), "work");
		await w.collect(repos.ws);
		rmSync(repos.ws.dir, { recursive: true });
		await w.prepare(repos.ws);
		expect(await head(home())).toBe(sha);
	});

	test("takes the pushed branch when it is ahead of ours", async () => {
		await w.prepare(repos.ws);
		write(home(), "new.txt", "work\n");
		const sha = await commitAll(home(), "work");
		await w.push(repos.ws, "home", sha);
		await w.release(repos.ws);
		await git(repos.at("clone", "home"), "branch", "--force", repos.ws.branch, "origin/main");
		await w.prepare(repos.ws);
		expect(await head(home())).toBe(sha);
	});

	test("refuses to choose between two histories", async () => {
		await w.prepare(repos.ws);
		write(home(), "a.txt", "a\n");
		await w.push(repos.ws, "home", await commitAll(home(), "a"));
		await git(home(), "reset", "--quiet", "--hard", "HEAD~1");
		write(home(), "b.txt", "b\n");
		const ours = await commitAll(home(), "b");
		await w.collect(repos.ws);
		rmSync(repos.ws.dir, { recursive: true });
		await expect(w.prepare(repos.ws)).rejects.toThrow("gone different ways");
		expect(await git(repos.at("clone", "home"), "rev-parse", repos.ws.branch)).toBe(ours);
	});

	test("does not touch a worktree that was left off its branch", async () => {
		await w.prepare(repos.ws);
		await git(home(), "checkout", "--quiet", "--detach");
		write(home(), "new.txt", "work\n");
		await expect(w.prepare(repos.ws)).rejects.toThrow("may hold work");
		expect(existsSync(join(home(), "new.txt"))).toBe(true);
	});

	test("clears away a checkout it died in", async () => {
		const clone = repos.at("clone", "home");
		await git(clone, "branch", repos.ws.branch, "origin/main");
		await git(clone, "worktree", "add", "--quiet", "--no-checkout", `${home()}.new`, repos.ws.branch);
		await w.prepare(repos.ws);
		expect(await w.unclean(repos.ws)).toEqual([]);
		expect(readFileSync(join(home(), "app.txt"), "utf8")).toBe("one\n");
	});

	test("a repo that has merged moves to its base, which holds the change", async () => {
		await w.prepare(repos.ws);
		write(pathOf(repos.ws, "api"), "new.txt", "work\n");
		await w.push(repos.ws, "api", await commitAll(pathOf(repos.ws, "api"), "work"));
		await repos.mergePr("api");
		const after = { ...repos.ws, sites: repos.ws.sites.map((s) => (s.name === "api" ? { ...s, writable: false } : s)) };
		await twice(() => w.prepare(after));
		// Also when its folder was made after the merge.
		await w.release(after);
		await twice(() => w.prepare(after));
		expect(await git(pathOf(after, "api"), "branch", "--show-current")).toBe("");
		expect(existsSync(join(pathOf(after, "api"), "new.txt"))).toBe(true);
		expect(Object.keys((await w.revision(after)).heads)).toEqual(["home"]);
	});
});
