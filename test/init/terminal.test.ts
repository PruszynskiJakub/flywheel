/** `flywheel init` as somebody at a terminal sees it. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { CLI, EXECUTORS, GOOD, PACKAGE, SETUP, machine } from "./fixture.ts";

describe("in a terminal", () => {
	test("Enter at every question sets the repo up", async () => {
		const it = await machine({ files: PACKAGE, config: EXECUTORS });
		const { code, text } = await it.typing("\n\n\n\n\n");
		expect(code).toBe(0);
		expect(text).toContain("Go ahead?");
		expect(await it.setup()).toMatchObject({ ci: false, roles: { builder: ["opus", "sonnet"], reviewer: ["sonnet", "opus"] }, checks: ["bun install --frozen-lockfile", "bun run check"] });
	});
	test("leaving at any question changes nothing", async () => {
		const it = await machine();
		it.change(({ repo }) => (repo.private = false));
		const before = await it.all();
		const answers = ["y", "make", "", "", "", "", "n"];
		for (let n = 0; n <= answers.length; n++) {
			const { code, text } = await it.typing(answers.slice(0, n).map((line) => `${line}\n`).join(""));
			expect([code, text.includes("Nothing was changed."), text.includes("Go ahead?")]).toEqual([1, true, n >= 6]);
			expect(await it.all()).toBe(before);
		}
	});
	test("Ctrl-C leaves as well", async () => {
		const it = await machine({ files: PACKAGE });
		const before = await it.all();
		it.write("tty.ts", 'Object.defineProperty(process.stdin, "isTTY", { value: true });\n');
		const child = Bun.spawn([process.execPath, "--preload", it.at("tty.ts"), CLI, "init"], { cwd: it.clone, env: it.env, stdin: "pipe", stdout: "pipe" });
		let text = "";
		for await (const part of child.stdout.pipeThrough(new TextDecoderStream())) {
			text += part;
			if (part.endsWith("> ")) child.kill("SIGINT");
		}
		expect(text).toEndWith("> \nNothing was changed.\n");
		expect(await child.exited).toBe(1);
		expect(await it.all()).toBe(before);
	});
	test("with a setup in place only the preview is asked about, and with `--yes` nothing", async () => {
		const it = await machine({ files: { [SETUP]: GOOD } });
		const { code, text } = await it.typing("n\n");
		expect([code, text.match(/\[Y\/n\]|\[y\/N\]|^> /gm)]).toEqual([1, ["[Y/n]"]]);
		expect((await it.typing("", "--yes")).code).toBe(0);
	});
	test("what is wrong is said before the first question", async () => {
		const it = await machine({ files: PACKAGE });
		it.change(({ repo }) => Object.assign(repo, { private: false, archived: true }));
		for (const args of [[], ["--builder", "big"]]) expect((await it.typing("y\n", ...args)).text).not.toContain("[y/N]");
	});
});
