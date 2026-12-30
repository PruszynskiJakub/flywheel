/** `flywheel status` and `flywheel doctor` before and after the setup PR is merged. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { loadRepo } from "../../src/intake/config.ts";
import { EXECUTORS, GOOD, PACKAGE, SETUP, machine } from "./fixture.ts";

describe("a repo that waits for its setup PR", () => {
	/** Nothing of this machine that could be wrong for reasons of its own. */
	async function waiting(base = "main", others: Record<string, Record<string, string>> = {}) {
		const it = await machine({ base, files: PACKAGE });
		for (const [branch, files] of Object.entries(others)) await it.push(branch, files);
		it.write("bin/claude", "#!/bin/sh\necho 2.0.0\n");
		chmodSync(it.at("bin/claude"), 0o755);
		it.write("home/config.yaml", `${EXECUTORS}sandbox: none\nminFreePercent: 0\nbins: { claude: ${it.at("bin/claude")} }\n`);
		expect((await it.init("--yes")).code).toBe(0);
		return it;
	}
	const URL_ = "https://github.com/acme/app/pull/1";
	test("is called that until the merge, and a repo as any other after it", async () => {
		const it = await waiting();
		const [status, doctor] = [await it.flywheel(["status"]), await it.flywheel(["doctor"])];
		expect(status.text).toContain(`acme/app WAITS FOR ITS SETUP PR: ${URL_}`);
		expect(status.text).not.toContain("BROKEN");
		expect(doctor.text).toContain(`note  acme/app config: waits for its setup PR: ${URL_}`);
		expect([doctor.code, doctor.text.includes("WRONG")]).toEqual([0, false]);

		await it.git(it.origin, "update-ref", "refs/heads/main", "refs/heads/flywheel-setup");
		it.change(({ pulls }) => pulls.forEach((pull) => (pull.state = "closed")));
		await it.git(it.clone, "fetch", "--quiet");
		const after = [await it.flywheel(["status"]), await it.flywheel(["doctor"])];
		for (const { text } of after) expect(text).not.toMatch(/BROKEN|WRONG|setup PR/i);
		expect(after[1]?.text).toContain("ok    acme/app config: base main");
	});
	test("is not served by the setup of a branch that is no longer the default one", async () => {
		const it = await waiting("trunk", { main: { [SETUP]: GOOD } });
		// What a pass of the watch reads: without a setup it starts nothing.
		const read = async () => {
			await it.git(it.clone, "fetch", "--quiet");
			return loadRepo(it.git, { slug: "acme/app", path: it.clone });
		};
		expect(await it.git(it.clone, "show", `origin/main:${SETUP}`)).toBe(GOOD.trimEnd());
		expect(await read()).toMatchObject({ absent: true });
		expect((await it.flywheel(["status"])).text).toContain(`acme/app WAITS FOR ITS SETUP PR: ${URL_}`);
		expect((await it.flywheel(["doctor"])).text).toContain(`note  acme/app config: waits for its setup PR: ${URL_}`);

		await it.git(it.origin, "update-ref", "refs/heads/trunk", "refs/heads/flywheel-setup");
		expect(await read()).toMatchObject({ ok: { base: "trunk" } });
	});
	test("a clone that does not know the default branch still finds the setup on `main` or `master`", async () => {
		for (const base of ["main", "master"]) {
			const it = await machine({ base, files: { [SETUP]: `${GOOD}base: ${base}\n` } });
			await it.git(it.clone, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
			expect(await loadRepo(it.git, { slug: "acme/app", path: it.clone })).toMatchObject({ ok: { base } });
			// As after the default branch was renamed, and the old one deleted.
			await it.git(it.clone, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/gone");
			expect(await loadRepo(it.git, { slug: "acme/app", path: it.clone })).toMatchObject({ ok: { base } });
		}
	});
	test("is told as before without the PR, or when GitHub cannot be asked", async () => {
		const it = await waiting();
		const same = async () => {
			const [status, doctor] = [await it.flywheel(["status"]), await it.flywheel(["doctor"])];
			for (const part of ["THE CONFIG OF acme/app IS BROKEN", `acme/app has no ${SETUP} on its default branch`, "`flywheel init`"]) expect(status.text).toContain(part);
			expect(doctor.text).toContain(`WRONG acme/app config: acme/app has no ${SETUP}`);
			expect(doctor.code).toBe(1);
		};
		it.change((github) => (github.online = false));
		await same();
		it.change((github) => {
			github.online = true;
			github.pulls.forEach((pull) => (pull.state = "closed"));
		});
		await same();
	});
	test("a file that is there and wrong is broken, whatever PR is open", async () => {
		const it = await waiting();
		await it.push("main", { [SETUP]: "roles: 7\n" });
		await it.git(it.clone, "fetch", "--quiet");
		it.change(({ refuses }) => refuses.push("GET pulls"));
		expect((await it.flywheel(["status"])).text).toContain("roles must be a map");
		expect((await it.flywheel(["doctor"])).text).toContain("WRONG acme/app config");
	});
});
