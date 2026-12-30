/** `flywheel init` where something is in place already. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXECUTORS, type Fake, GOOD, PACKAGE, SETUP, entryOf, machine, openPulls, stops } from "./fixture.ts";

describe("what is there already", () => {
	const served = (it: Fake) => it.write("home/config.yaml", `${EXECUTORS}repos:\n  ${entryOf(it)}\n`);

	test("a setup on the default branch: only the label it names and the entry", async () => {
		const it = await machine({ files: { ...PACKAGE, [SETUP]: `label: robots\n${GOOD}` } });
		const { code, text } = await it.init("--yes", "--check", "x", "--no-ci");
		expect(code).toBe(0);
		expect(text).toContain("these flags have no effect: --check, --no-checks, --ci, --no-ci");
		expect(text).toContain("the setup, on `main`");
		expect(it.state()).toMatchObject({ labels: [{ name: "robots" }], pulls: [] });
		expect(await it.git(it.origin, "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
		expect(it.config()).toContain(entryOf(it));
		// Then everything is in place, and there is nothing to say yes to.
		const before = await it.all();
		const again = await it.init();
		expect(again).toMatchObject({ code: 0, text: expect.stringContaining("Everything is in place") });
		expect(await it.all()).toBe(before);
	});
	test("a setup PR: its link, and the label that its file names", async () => {
		const it = await machine({ files: PACKAGE });
		await it.push("flywheel-setup", { [SETUP]: `label: robots\n${GOOD}` });
		const pull = { number: 7, title: "x", body: "", draft: false, state: "open" as const, html_url: "https://github.com/acme/app/pull/7", head: { ref: "flywheel-setup", repo: { full_name: "acme/app" } }, base: { ref: "main" } };
		it.change((github) => github.pulls.push(pull));
		const { code, text } = await it.init("--yes");
		expect(code).toBe(0);
		expect(text).toContain("merge https://github.com/acme/app/pull/7");
		expect(it.state()).toMatchObject({ labels: [{ name: "robots" }], pulls: [pull] });
		expect((await it.init()).code).toBe(0);
	});
	test("a PR from a fork, or to another branch, is not the setup PR", async () => {
		const it = await machine({ files: PACKAGE });
		const pull = { number: 1, title: "x", body: "", draft: false, state: "open" as const, html_url: "https://github.com/acme/app/pull/1", head: { ref: "flywheel-setup", repo: { full_name: "acme/fork" } }, base: { ref: "main" } };
		it.change((github) => github.pulls.push(pull, { ...pull, number: 2, head: { ...pull.head, repo: { full_name: "acme/app" } }, base: { ref: "old" }, state: "closed" }));
		served(it);
		expect((await it.flywheel(["status"])).text).toContain("THE CONFIG OF acme/app IS BROKEN");
		const { code, text } = await it.init("--yes");
		expect(code).toBe(0);
		expect(text).toContain("merge https://github.com/acme/app/pull/3");
	});
	test("a file from an earlier init in the checkout: the PR carries it as it is", async () => {
		const it = await machine({ files: PACKAGE });
		const text = `# My own words.\nlabel: flywheel\n${GOOD}ci: true   # yes\n\n`;
		it.write(`clone/${SETUP}`, text);
		const said = await it.init("--yes", "--builder", "fast");
		expect(said.code).toBe(0);
		expect(said.text).toContain(`as it is in your checkout (${join(it.clone, SETUP)})`);
		expect(said.text).toContain("have no effect: --builder");
		expect(await it.git(it.origin, "cat-file", "-s", `flywheel-setup:${SETUP}`)).toBe(String(text.length));
		expect(`${await it.git(it.origin, "show", `flywheel-setup:${SETUP}`)}\n\n`).toBe(text);
		expect(readFileSync(join(it.clone, SETUP), "utf8")).toBe(text);
	});
	test("a setup PR that was closed: it asks again and opens another", async () => {
		const it = await machine({ files: PACKAGE });
		await it.init("--yes");
		it.change(({ pulls }) => pulls.forEach((pull) => (pull.state = "closed")));
		expect((await it.init("--yes", "--check", "make")).code).toBe(0);
		expect((await it.setup()).checks).toEqual(["make"]);
		expect(openPulls(it)).toHaveLength(1);
		expect(await it.git(it.origin, "rev-list", "--count", "main..flywheel-setup")).toBe("1");
	});
	test("a setup that is wrong stops it, wherever it is", async () => {
		const wrong = "roles: { builder: [a] }\n";
		const pushed = await machine({ files: { [SETUP]: wrong } });
		await stops(pushed, ["--yes"], "on `main` is wrong", "roles.reviewer");
		const local = await machine();
		local.write(`clone/${SETUP}`, wrong);
		await stops(local, ["--yes"], `${SETUP} is wrong`, "roles.reviewer");
		local.write(`clone/${SETUP}`, `base: old\n${GOOD}`);
		await stops(local, ["--yes"], "names the base `old`");
		local.write(`clone/${SETUP}`, GOOD);
		local.change(({ repo }) => (repo.private = false));
		await stops(local, ["--yes", "--public"], "does not say `public: true`");
	});
	test("a setup for executors that this machine does not have", async () => {
		const it = await machine({ files: { [SETUP]: "roles: { builder: [big], reviewer: [small, big] }\n" } });
		const { code, text } = await it.init("--yes");
		expect(code).toBe(1);
		expect(text).toContain("builder: big; reviewer: small or big");
		expect(it.state().labels).toHaveLength(1);
		expect(it.config()).toContain(entryOf(it));
	});
	test("a branch without a PR is replaced only when it holds nothing but a setup", async () => {
		const it = await machine({ files: PACKAGE });
		await it.push("flywheel-setup", { [SETUP]: "old\n" });
		await it.push("main", { "later.txt": "" });
		expect((await it.init("--yes")).code).toBe(0);
		expect((await it.setup()).checks).toHaveLength(2);
		const other = await machine({ files: PACKAGE });
		await other.push("flywheel-setup", { [SETUP]: "old\n", "work.txt": "days of it\n" });
		await stops(other, ["--yes"], "branch `flywheel-setup` that changes more than");
	});
	test("an `origin/HEAD` that points elsewhere is put right, when nothing else is missing", async () => {
		const it = await machine({ files: { [SETUP]: GOOD } });
		served(it);
		it.change(({ labels }) => labels.push({ name: "Flywheel" }));
		await it.git(it.clone, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/other");
		await stops(it, [], "Point `origin/HEAD`", "`--yes`");
		expect((await it.init("--yes")).code).toBe(0);
		expect(await it.git(it.clone, "symbolic-ref", "refs/remotes/origin/HEAD")).toBe("refs/remotes/origin/main");
	});
});
