/** What stops `flywheel init` before it changes anything. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { EXECUTORS, PACKAGE, machine, stops } from "./fixture.ts";

describe("before the first question it stops", () => {
	test("when the machine config is wrong, or names no executor", async () => {
		const it = await machine({ files: PACKAGE, config: "cap: many\n" });
		await stops(it, ["--yes"], "cap must be a whole number");
		it.write("home/config.yaml", "repos: []\n");
		await stops(it, ["--yes"], "names no executor");
		rmSync(it.at("home/config.yaml"));
		symlinkSync(it.at("nowhere.yaml"), it.at("home/config.yaml"));
		await stops(it, ["--yes"], "is a link to a file that is not there");
	});
	test("without a repo, or an origin on GitHub", async () => {
		const it = await machine({ files: PACKAGE });
		const outside = await it.flywheel(["init", "--yes"], { cwd: it.root });
		expect(outside).toMatchObject({ code: 1, text: expect.stringContaining("not in a git repository") });
		await stops(it, ["nowhere", "--yes"], "There is no folder ");
		const origins = [
			["git@gitlab.com:acme/app.git", "is on gitlab.com. A home has to be on GitHub"],
			["https://me:secret@git.acme.test/acme/app", "is on git.acme.test. A home has to be on GitHub"],
			[it.origin, "is no address on GitHub"],
			["git@github.com:acme/other.git", "GitHub knows no acme/other"],
		];
		for (const [origin, why] of origins) {
			await it.git(it.clone, "config", "remote.origin.url", origin as string);
			expect(await stops(it, ["--yes"], why as string)).not.toContain("secret");
		}
		await it.git(it.clone, "remote", "remove", "origin");
		await stops(it, ["--yes"], "has no `origin`");
	});
	test("when an SSH alias, and each way to write the address, are fine", async () => {
		for (const origin of ["work:acme/app.git", "https://github.com/acme/app", "ssh://git@github.com/Acme/App.git"]) {
			const it = await machine({ files: PACKAGE });
			// GitHub does not mind capitals, and the folder that stands in for it may.
			await it.git(it.clone, "config", `url.${it.origin}.insteadOf`, origin);
			await it.git(it.clone, "config", "remote.origin.url", origin);
			expect((await it.init("--yes")).code).toBe(0);
		}
	});
	test("without `gh`, a login or a network", async () => {
		const it = await machine({ files: PACKAGE, config: `${EXECUTORS}bins: { gh: ${"/nowhere/gh"} }\n` });
		await stops(it, ["--yes"], "`/nowhere/gh`, the GitHub CLI, cannot be started", "gh auth login");
		rmSync(it.at("home/config.yaml"));
		it.change((github) => (github.signedIn = false));
		await stops(it, ["--yes"], "not signed in", "gh auth login");
		it.change((github) => Object.assign(github, { signedIn: true, online: false }));
		await stops(it, ["--yes"], "GitHub could not be asked", "error connecting");
	});
	test("when nobody may push, or nothing can be fetched", async () => {
		const it = await machine({ files: PACKAGE });
		it.change(({ repo }) => (repo.archived = true));
		await stops(it, ["--yes"], "is archived");
		it.change(({ repo }) => Object.assign(repo, { archived: false, permissions: { push: false } }));
		await stops(it, ["--yes"], "may not push to acme/app");
		it.change(({ repo }) => (repo.permissions.push = true));
		renameSync(it.origin, `${it.origin}.gone`);
		const { code, text } = await it.init("--yes");
		expect([code, it.state().writes, existsSync(it.home)]).toEqual([1, [], false]);
		expect(text).toContain("could not be fetched");
	});
	test("when the repo has nothing in it", async () => {
		await stops(await machine({ files: {} }), ["--no-checks", "--yes"], "is empty on GitHub");
	});
	test("when the machine serves another clone of it", async () => {
		const it = await machine({ files: PACKAGE, config: `${EXECUTORS}repos:\n  - { slug: ACME/app, path: /other/app }\n` });
		await stops(it, ["--yes"], "/other/app", it.clone);
		// The same clone, reached through a link and written with capitals, is not another one.
		symlinkSync(it.clone, it.at("link"));
		it.write("home/config.yaml", `${EXECUTORS}repos:\n  - { slug: ACME/app, path: ${it.at("link")} }\n`);
		const before = it.config();
		expect((await it.init("--yes")).code).toBe(0);
		expect(it.config()).toBe(before);
	});
	test("and uses the programs that the machine config names", async () => {
		const it = await machine({ files: PACKAGE });
		mkdirSync(it.at("own"));
		renameSync(it.at("bin/gh"), it.at("own/gh"));
		renameSync(it.at("bin/github.json"), it.at("own/github.json"));
		it.write("bin/gh", "#!/bin/sh\nexit 9\n");
		it.write("own/git", `#!/bin/sh\necho used >>"${it.at("own/log")}"\nexec git "$@"\n`);
		for (const file of ["bin/gh", "own/git"]) chmodSync(it.at(file), 0o755);
		it.write("home/config.yaml", `${EXECUTORS}bins: { gh: ${it.at("own/gh")}, git: ${it.at("own/git")} }\n`);
		expect((await it.init("--yes")).code).toBe(0);
		expect(existsSync(it.at("own/log"))).toBe(true);
	});
});

describe("flags", () => {
	test("that are wrong or contradict each other change nothing", async () => {
		const it = await machine({ files: PACKAGE });
		await stops(it, ["--check", "x", "--no-checks", "--yes"], "contradict");
		await stops(it, ["--ci", "--no-ci", "--yes"], "contradict");
		await stops(it, ["--frobnicate", "--yes"], "--frobnicate");
		await stops(it, ["--yes", "--check"], "--check");
		await stops(it, ["--check", " ", "--yes"], "`--check` needs a command");
		await stops(it, ["--builder", ",", "--yes"], "`--builder` needs the name");
		await stops(it, ["--builder", "fast,big,constructor", "--yes"], "no executor `big` or `constructor`", "strong, fast");
		await stops(it, [".", "..", "--yes"], "one path");
	});
	test("that only the dev can give are asked for by name", async () => {
		const it = await machine();
		it.change(({ repo }) => (repo.private = false));
		await stops(it, ["--yes"], "`--public`", '`--check "<command>"`', "`--no-checks`");
		await stops(it, ["--yes", "--public"], "`--no-checks`");
		await stops(it, ["--yes", "--no-checks"], "`--public`");
		await stops(it, ["--public", "--no-checks"], "`--yes`", "    public: true", "    checks: []");
	});
	test("with a secret in them do not reach GitHub", async () => {
		const it = await machine();
		await stops(it, ["--check", `TOKEN=ghp_${"a1B2c3D4e5".repeat(4)} npm test`, "--yes"], "would hold");
	});
	test("are in the help", async () => {
		const { text } = await (await machine()).flywheel(["--help"]);
		for (const flag of ["<path>", "--check", "--no-checks", "--builder", "--reviewer", "--ci", "--no-ci", "--public", "--yes"]) expect(text).toContain(flag);
	});
});
