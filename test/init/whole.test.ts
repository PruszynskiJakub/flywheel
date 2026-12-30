/** `flywheel init` from an empty machine to an open setup PR. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXECUTORS, PACKAGE, SETUP, ORIGIN, entryOf, machine, openPulls, stops } from "./fixture.ts";

describe("the whole way", () => {
	test("on a new machine", async () => {
		const it = await machine({ base: "trunk", files: PACKAGE });
		// As in a clone made before the default branch was renamed.
		await it.git(it.clone, "update-ref", "refs/remotes/origin/old", "HEAD");
		await it.git(it.clone, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/old");

		const preview = await stops(it, [], "`--yes`", "Make the label `flywheel`", "`flywheel-setup` to `trunk`", "    base: trunk", '    checks: ["bun install --frozen-lockfile", "bun run check"]', "    executors:", `      ${entryOf(it)}`);
		const { code, text } = await it.init("--yes");
		expect(code).toBe(0);
		for (const line of preview.split("\n").filter((line) => line.startsWith("    "))) expect(text).toContain(line);
		expect(text).toContain("The last step: merge https://github.com/acme/app/pull/1");
		expect(text).toContain("No watch is running");

		expect(it.state().labels).toEqual([{ name: "flywheel" }]);
		expect(it.state().pulls).toMatchObject([{ title: "Set up Flywheel", draft: false, head: { ref: "flywheel-setup" }, base: { ref: "trunk" } }]);
		expect(await it.git(it.origin, "log", "--format=%an <%ae> %s", "trunk..flywheel-setup")).toBe("Dev <dev@example.com> Set up Flywheel");
		expect(await it.git(it.origin, "diff", "--name-status", "trunk", "flywheel-setup")).toBe(`A\t${SETUP}`);
		expect(await it.setup()).toMatchObject({ base: "trunk", ci: false, public: false, roles: { builder: ["strong", "fast"], reviewer: ["fast", "strong"] } });
		expect(it.config()).toContain("strong: { harness: claude, model: opus, thinking: high }");
		expect(it.config()).toEndWith(`repos:\n  ${entryOf(it)}\n`);
		expect(await it.git(it.clone, "symbolic-ref", "refs/remotes/origin/HEAD")).toBe("refs/remotes/origin/trunk");
	});

	test("on a machine with a config, with every answer as a flag", async () => {
		const it = await machine({ files: { ".github/workflows/ci.yml": "on: push\n" }, config: `# mine\n${EXECUTORS}repos:\n  - { slug: a/b, path: /x } # other\n` });
		it.change(({ repo }) => (repo.private = false));
		const { code, text } = await it.init("--public", "--check", 'test "a b"', "--check", "make", "--builder", "sonnet", "--reviewer=opus, sonnet", "--no-ci", "--yes");
		expect(code).toBe(0);
		expect(text).toContain(`    +   ${entryOf(it)}`);
		expect(await it.setup()).toMatchObject({ base: "main", checks: ['test "a b"', "make"], ci: false, public: true, roles: { builder: ["sonnet"], reviewer: ["opus", "sonnet"] } });
		expect(it.config()).toBe(`# mine\n${EXECUTORS}repos:\n  - { slug: a/b, path: /x } # other\n  ${entryOf(it)}\n`);
	});

	test("a workflow is waited for, and `--ci` and `--no-checks` count", async () => {
		const it = await machine({ files: { ".github/workflows/ci.yml": "on: push\n" } });
		expect((await it.init("--no-checks", "--yes")).code).toBe(0);
		expect(await it.git(it.origin, "show", `flywheel-setup:${SETUP}`)).not.toContain("ci:");
		expect(await it.setup()).toMatchObject({ checks: [], ci: true });
		const other = await machine({ files: PACKAGE });
		expect((await other.init("--ci", "--yes")).code).toBe(0);
		expect(await other.setup()).toMatchObject({ ci: true });
	});

	test("in the middle of other work, which stays as it is", async () => {
		const it = await machine({ files: { ...PACKAGE, "app.txt": "one\n" } });
		await it.git(it.clone, "checkout", "--quiet", "-b", "mine");
		writeFileSync(join(it.clone, "app.txt"), "staged\n");
		await it.git(it.clone, "add", "app.txt");
		writeFileSync(join(it.clone, "app.txt"), "not staged\n");
		writeFileSync(join(it.clone, "new.txt"), "untracked\n");
		// What the checkout says of itself is not what a story will find.
		rmSync(join(it.clone, "package.json"));
		const look = async () => [await it.git(it.clone, "status", "--porcelain=v2", "--branch"), await it.git(it.clone, "for-each-ref", "refs/heads"), await it.git(it.clone, "diff"), await it.git(it.clone, "diff", "--cached"), readFileSync(join(it.clone, ".git/index")).toString("hex"), await it.git(it.clone, "stash", "list")];
		const before = await look();
		expect((await it.init("--yes")).code).toBe(0);
		expect(await look()).toEqual(before);
		expect(existsSync(join(it.clone, SETUP))).toBe(false);
		expect((await it.setup()).checks).toEqual(["bun install --frozen-lockfile", "bun run check"]);
	});

	test("from a subfolder, a linked worktree, a link and by its path", async () => {
		const it = await machine({ files: { ...PACKAGE, "src/x.ts": "" } });
		await it.git(it.clone, "worktree", "add", "--quiet", it.at("tree"));
		symlinkSync(it.clone, it.at("link"));
		for (const [cwd, ...path] of [[join(it.clone, "src")], [it.at("tree")], [it.root, "clone"], [it.root, "link/src"]]) {
			rmSync(it.home, { recursive: true, force: true });
			expect((await it.flywheel(["init", ...path, "--yes"], { cwd: cwd as string })).code).toBe(0);
			expect(it.config()).toContain(entryOf(it));
		}
		expect(openPulls(it)).toHaveLength(1);
	});
});

describe("a config.yaml that is there", () => {
	test("keeps its rights, and stays a link when it is one", async () => {
		const it = await machine({ files: PACKAGE });
		it.write("dotfiles/flywheel.yaml", EXECUTORS);
		chmodSync(it.at("dotfiles/flywheel.yaml"), 0o640);
		mkdirSync(it.home);
		symlinkSync("../dotfiles/flywheel.yaml", it.at("home/config.yaml"));
		const { ino } = statSync(it.at("dotfiles/flywheel.yaml"));
		expect((await it.init("--yes")).code).toBe(0);
		expect(lstatSync(it.at("home/config.yaml")).isSymbolicLink()).toBe(true);
		expect(readFileSync(it.at("dotfiles/flywheel.yaml"), "utf8")).toBe(`${EXECUTORS}repos:\n  ${entryOf(it)}\n`);
		const now = statSync(it.at("dotfiles/flywheel.yaml"));
		expect(now.mode & 0o777).toBe(0o640);
		// Another file under the same name: it was replaced in one step.
		expect(now.ino).not.toBe(ino);
		expect(await it.git(it.root, "ls-files", "--no-index", "--others", "dotfiles").catch(() => "")).toBe("");
	});
	test("of another shape is left alone, and the rest is done", async () => {
		const config = `${EXECUTORS}repos: [{ slug: a/b, path: /x }] # in one line\n`;
		const it = await machine({ files: PACKAGE, config });
		const { code, text } = await it.init("--yes");
		expect(code).toBe(1);
		expect(text).toContain("is left alone");
		expect(text).toContain(`\n  ${entryOf(it)}\n`);
		expect(it.config()).toBe(config);
		expect([it.state().labels.length, openPulls(it).length]).toEqual([1, 1]);
		// Nothing is left to say yes to, but the line is still missing.
		expect(await it.init()).toMatchObject({ code: 1, text: expect.stringContaining(entryOf(it)) });
	});
});

test("the address in the clone stays the one on GitHub", async () => {
	const it = await machine({ files: PACKAGE });
	await it.init("--yes");
	expect(await it.git(it.clone, "config", "--get", "remote.origin.url")).toBe(ORIGIN);
});
