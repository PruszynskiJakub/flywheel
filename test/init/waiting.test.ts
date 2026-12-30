/** `flywheel status` and `flywheel doctor` before and after the setup PR is merged. The real command, and what is left on disk, in git and on GitHub. */
import { describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { EXECUTORS, PACKAGE, SETUP, machine } from "./fixture.ts";

describe("a repo that waits for its setup PR", () => {
	/** Nothing of this machine that could be wrong for reasons of its own. */
	async function waiting() {
		const it = await machine({ files: PACKAGE });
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
