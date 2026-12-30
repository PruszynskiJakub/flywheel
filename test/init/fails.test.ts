/** `flywheel init` when a step fails, and again after it. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EXECUTORS, type Fake, PACKAGE, SETUP, entryOf, machine, openPulls, stops } from "./fixture.ts";

describe("a step that fails", () => {
	/** The first run stops where it should, the second does only the rest. */
	async function twice(it: Fake, mend: () => void, done: string, missing: string): Promise<string> {
		const first = await it.init("--yes");
		expect(first.code).toBe(1);
		const line = (start: string) => first.text.split("\n").find((line) => line.startsWith(start)) ?? "";
		for (const part of done.split("; ")) expect(line("Done: the ") + first.text.split("\n").findLast((line) => line.startsWith("Done: "))).toContain(part);
		expect(line("Not done: ")).toBe(`Not done: ${missing}.`);
		expect(first.text).toContain("Run `flywheel init` again");
		mend();
		it.change((github) => Object.assign(github, { writes: [], refuses: [], meanwhile: {} }));
		const second = await it.init("--yes");
		expect(second.code).toBe(0);
		expect(openPulls(it)).toHaveLength(1);
		expect(it.state().labels).toHaveLength(1);
		expect(it.config()).toContain(entryOf(it));
		return second.text;
	}
	test("the label", async () => {
		const it = await machine({ files: PACKAGE });
		it.change(({ refuses }) => refuses.push("POST labels"));
		await twice(it, () => expect([existsSync(it.home), it.state().pulls]).toEqual([false, []]), "nothing", `the label \`flywheel\`; the PR "Set up Flywheel"; the repo in ${it.home}/config.yaml`);
	});
	test("the branch, which somebody else pushed to since the look", async () => {
		const it = await machine({ files: PACKAGE });
		const theirs = await it.push("theirs", { [SETUP]: "theirs\n" });
		it.change(({ meanwhile }) => (meanwhile["POST labels"] = `git -C '${it.origin}' update-ref refs/heads/flywheel-setup ${theirs}`));
		let kept = "";
		const second = await twice(it, () => (kept = readFileSync(join(it.origin, "refs/heads/flywheel-setup"), "utf8").trim()), "the label", `the PR "Set up Flywheel"; the repo in ${it.home}/config.yaml`);
		expect(kept).toBe(theirs);
		expect(second).toContain("in place of what that branch has now");
	});
	test("the PR, when its branch is there already", async () => {
		const it = await machine({ files: PACKAGE });
		it.change(({ refuses }) => refuses.push("POST pulls"));
		await twice(it, () => {}, "the label `flywheel`; the branch `flywheel-setup` on GitHub", `the PR "Set up Flywheel"; the repo in ${it.home}/config.yaml`);
		expect(it.state().writes).toEqual(["POST pulls"]);
	});
	test("the machine config, which changed since the preview", async () => {
		const it = await machine({ files: PACKAGE, config: EXECUTORS });
		it.change(({ meanwhile }) => (meanwhile["POST pulls"] = `echo 'cap: 2' >>'${it.home}/config.yaml'`));
		const second = await twice(it, () => expect(it.config()).toBe(`${EXECUTORS}cap: 2\n`), "the setup PR, https://github.com/acme/app/pull/1", `the repo in ${it.home}/config.yaml`);
		expect(second).toContain("the setup PR, https://github.com/acme/app/pull/1");
		expect(it.state().writes).toEqual([]);
	});
	test("the machine config, which has appeared since the preview", async () => {
		const it = await machine({ files: PACKAGE });
		const theirs = "executors: { strong: { model: opus }, fast: { model: sonnet } }\n";
		it.change(({ meanwhile }) => (meanwhile["POST pulls"] = `mkdir -p '${it.home}' && printf '%s' '${theirs}' >'${it.home}/config.yaml'`));
		await twice(it, () => expect(it.config()).toBe(theirs), "the setup PR", `the repo in ${it.home}/config.yaml`);
	});
});
