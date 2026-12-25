import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { exec } from "../../src/exec.ts";
import { pathOf, workspaces } from "../../src/git/workspace.ts";
import { Unreachable } from "../../src/kernel/tick.ts";
import { commitAll, git, OWN, realRepos, write } from "./repos.ts";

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

describe("mergeBase", () => {
	const refetch = () => w.prepare(repos.ws);

	test("merges cleanly once", async () => {
		await w.prepare(repos.ws);
		write(home(), "new.txt", "work\n");
		await commitAll(home(), "work");
		await repos.mateCommits("home", "other.txt", "theirs\n");
		await refetch();
		expect(await w.mergeBase(repos.ws, "home")).toEqual([]);
		const merged = await head(home());
		expect(await w.mergeBase(repos.ws, "home")).toEqual([]);
		expect(await head(home())).toBe(merged);
		expect(existsSync(join(home(), "other.txt"))).toBe(true);
	});

	test("leaves a conflict open, and repeating it keeps what was resolved", async () => {
		await w.prepare(repos.ws);
		write(home(), "app.txt", "ours\n");
		await commitAll(home(), "ours");
		await repos.mateCommits("home", "app.txt", "theirs\n");
		await refetch();
		expect(await twice(() => w.mergeBase(repos.ws, "home"))).toEqual(["app.txt"]);
		await expect(w.revision(repos.ws)).rejects.toThrow("not committed: home/app.txt");
		write(home(), "app.txt", "both\n");
		await git(home(), "add", "app.txt");
		expect(await w.mergeBase(repos.ws, "home")).toEqual([]);
		expect(readFileSync(join(home(), "app.txt"), "utf8")).toBe("both\n");
		await git(home(), "commit", "--quiet", "--no-edit");
		expect(await w.mergeBase(repos.ws, "home")).toEqual([]);
	});

	test("a merge resolved to our own side still counts as not committed", async () => {
		await w.prepare(repos.ws);
		write(home(), "app.txt", "ours\n");
		await commitAll(home(), "ours");
		await repos.mateCommits("home", "app.txt", "theirs\n");
		await refetch();
		await w.mergeBase(repos.ws, "home");
		await git(home(), "checkout", "--quiet", "--ours", "app.txt");
		await git(home(), "add", "app.txt");
		expect(await w.unclean(repos.ws)).toEqual(["home/ (a merge that is not committed)"]);
	});
});

describe("mergeTheirs", () => {
	/** A person works on the story's own branch. */
	const theyPush = async (file: string, text: string): Promise<void> => {
		const mate = repos.at("mate", "home");
		await git(mate, "fetch", "--quiet", "origin");
		await git(mate, "checkout", "--quiet", "-B", repos.ws.branch, `origin/${repos.ws.branch}`);
		write(mate, file, text);
		await commitAll(mate, "theirs");
		await git(mate, "push", "--quiet", "origin", repos.ws.branch);
	};
	const ours = async (file: string, text: string): Promise<void> => {
		write(home(), file, text);
		await commitAll(home(), "ours");
	};

	test("nothing is taken in when nobody pushed", async () => {
		await w.prepare(repos.ws);
		expect(await w.mergeTheirs(repos.ws, "home")).toBeNull();
		await ours("a.txt", "1\n");
		await w.push(repos.ws, "home", await head(home()));
		await w.prepare(repos.ws);
		expect(await w.mergeTheirs(repos.ws, "home")).toBeNull();
	});

	test("branches that went different ways come together, also after the worktree is gone", async () => {
		await w.prepare(repos.ws);
		await ours("a.txt", "1\n");
		await w.push(repos.ws, "home", await head(home()));
		await theyPush("b.txt", "theirs\n");
		await ours("c.txt", "ours\n");
		await w.release(repos.ws);
		await expect(w.prepare(repos.ws)).rejects.toThrow("gone different ways");
		await w.prepare(repos.ws, true);
		expect(await w.mergeTheirs(repos.ws, "home")).toEqual([]);
		expect(["a.txt", "b.txt", "c.txt"].every((file) => existsSync(join(home(), file)))).toBe(true);
		await w.push(repos.ws, "home", await head(home()));
	});

	test("a conflict is left open", async () => {
		await w.prepare(repos.ws);
		await ours("a.txt", "1\n");
		await w.push(repos.ws, "home", await head(home()));
		await theyPush("a.txt", "theirs\n");
		await ours("a.txt", "ours\n");
		await w.prepare(repos.ws, true);
		expect(await twice(() => w.mergeTheirs(repos.ws, "home"))).toEqual(["a.txt"]);
	});
});

describe("revision", () => {
	test("Flywheel's own files move the head but not the content; anything else moves both", async () => {
		await w.prepare(repos.ws);
		const start = await w.revision(repos.ws);
		await twice(() => w.commit(repos.ws, "home", { "spec/review.md": "## Round 1\n" }, "review round 1"));
		const round = await w.revision(repos.ws);
		expect(round.heads.home).not.toBe(start.heads.home);
		expect(round.content).toBe(start.content);
		expect(await git(home(), "rev-list", "--count", "origin/main..HEAD")).toBe("1");

		write(pathOf(repos.ws, "api"), "app.txt", "two\n");
		await commitAll(pathOf(repos.ws, "api"), "work");
		const work = await w.revision(repos.ws);
		expect(work.content).not.toBe(round.content);
		expect(work.heads.home).toBe(round.heads.home);
	});

	test("a file of the same name in a member is ordinary work", async () => {
		await w.prepare(repos.ws);
		const start = await w.revision(repos.ws);
		write(pathOf(repos.ws, "api"), OWN[0] as string, "x\n");
		await commitAll(pathOf(repos.ws, "api"), "work");
		expect((await w.revision(repos.ws)).content).not.toBe(start.content);
	});

	test("is refused while a file is not tracked", async () => {
		await w.prepare(repos.ws);
		write(home(), "stray/file.txt", "x\n");
		await expect(w.revision(repos.ws)).rejects.toThrow("not committed: home/stray/file.txt");
	});
});

describe("push", () => {
	test("pushes the named commit, not whatever came after it", async () => {
		await w.prepare(repos.ws);
		write(home(), "a.txt", "a\n");
		const cleared = await commitAll(home(), "a");
		write(home(), "b.txt", "b\n");
		await commitAll(home(), "b");
		await twice(() => w.push(repos.ws, "home", cleared));
		expect(await git(repos.at("origin", "home"), "rev-parse", repos.ws.branch)).toBe(cleared);
	});

	test("never overwrites someone else's commit: that is a refusal", async () => {
		await w.prepare(repos.ws);
		const mate = repos.at("mate", "home");
		await git(mate, "checkout", "--quiet", "-b", repos.ws.branch);
		write(mate, "theirs.txt", "x\n");
		await commitAll(mate, "theirs");
		await git(mate, "push", "--quiet", "origin", repos.ws.branch);
		write(home(), "ours.txt", "x\n");
		const error = await w.push(repos.ws, "home", await commitAll(home(), "ours")).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(Error);
		expect(error).not.toBeInstanceOf(Unreachable);
	});
});

test("release removes the folder and keeps the commits", async () => {
	await w.prepare(repos.ws);
	write(home(), "new.txt", "work\n");
	const sha = await commitAll(home(), "work");
	await twice(() => w.release(repos.ws));
	expect(existsSync(repos.ws.dir)).toBe(false);
	expect(await git(repos.at("clone", "home"), "rev-parse", repos.ws.branch)).toBe(sha);
});

describe("unreachable", () => {
	test("a real connection that is refused", async () => {
		const clone = repos.at("clone", "home");
		await git(clone, "remote", "set-url", "origin", "http://127.0.0.1:1/x.git");
		await expect(w.prepare(repos.ws)).rejects.toBeInstanceOf(Unreachable);
	});
});

test("a parent git's variables do not lead it to another repo", async () => {
	const here = repos.at("clone", "home");
	const script = `import { exec } from ${JSON.stringify(join(import.meta.dir, "../../src/exec.ts"))}; import { gitWith } from ${JSON.stringify(join(import.meta.dir, "../../src/git/git.ts"))}; console.log(await gitWith(exec)(${JSON.stringify(here)}, "rev-parse", "--absolute-git-dir"));`;
	const result = await exec({ argv: [process.execPath, "-e", script], env: { ...process.env, GIT_DIR: join(repos.at("clone", "api"), ".git") } });
	expect(result.stdout.trim()).toBe(join(here, ".git"));
});
