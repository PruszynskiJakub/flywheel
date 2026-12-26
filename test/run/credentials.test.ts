import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canHide, confined, hiddenFiles, isHiddenVariable, npmrcWithoutLogin, sandboxProfile } from "../../src/run/credentials.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "fw-home-")));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const put = (file: string, text: string): void => writeFileSync(join(home, file), text);
mkdirSync(join(home, ".ssh"));
mkdirSync(join(home, "dotfiles"));
put(".ssh/id", "fake key");
put("dotfiles/npmrc", "registry=https://npm.acme.test/\n@acme:registry=https://npm.acme.test/\n//npm.acme.test/:_auth=ZmFrZQ==\n_password=fake\n@b:registry=https://me:fake@npm.b.test/\nsave-exact=true\n");
symlinkSync(join(home, "dotfiles/npmrc"), join(home, ".npmrc"));
put(".zshrc", 'alias l=ls\nexport ACME_API_KEY="fake"\n');
put(".zprofile", 'export PATH="$HOME/bin:$PATH"\nexport ACME_TOKEN="$OTHER"\n');

test("logins are hidden, with where their links lead, and shell profiles only when they hold a key", () => {
	const hidden = hiddenFiles([], home);
	for (const file of [".npmrc", "dotfiles/npmrc", ".ssh", ".zshrc"]) expect(hidden).toContain(join(home, file));
	expect(hidden).not.toContain(join(home, ".zprofile"));
	const some = hiddenFiles(["~/.npmrc", "$ACME_API_KEY"], home);
	expect(some).not.toContain(join(home, ".npmrc"));
	expect(some).not.toContain(join(home, "dotfiles/npmrc"));
	expect(some).toContain(join(home, ".ssh"));
	expect(hiddenFiles(["~"], home)).toEqual([]);
});

test("variables that hold a key are hidden, but not Claude Code's own", () => {
	expect(["ACME_API_KEY", "DB_PASSWORD", "GITHUB_PERSONAL_ACCESS_TOKEN", "CLAUDE_INSIGHTS_API_KEY"].every((name) => isHiddenVariable(name))).toBe(true);
	expect(["PATH", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "TOKENIZERS_PARALLELISM"].some((name) => isHiddenVariable(name))).toBe(false);
	expect(isHiddenVariable("ACME_API_KEY", ["$ACME_API_KEY"])).toBe(false);
});

test("of .npmrc only the registries are left", () => {
	expect(npmrcWithoutLogin(home)).toBe("registry=https://npm.acme.test/\n@acme:registry=https://npm.acme.test/\n");
	expect(npmrcWithoutLogin(join(home, "nobody"))).toBe("");
});

test.if(canHide())("macOS refuses them to everything the agent starts, and lets the rest through", () => {
	const profile = join(home, "sandbox.sb");
	writeFileSync(profile, sandboxProfile(hiddenFiles([], home)));
	const run = (script: string) => {
		const { exitCode, stdout } = Bun.spawnSync(confined(["sh", "-c", script], profile), { cwd: home, stderr: "ignore" });
		return exitCode === 0 ? stdout.toString() : "refused";
	};
	for (const script of ["cat .npmrc", "cat dotfiles/npmrc", "cat .NPMRC", "cat .ssh/id", "cat .zshrc", "cp .npmrc copy", "ln -s .ssh link; cat link/id", "mv .ssh moved", "mv dotfiles/npmrc moved", `${process.execPath} -e 'await Bun.file(".ssh/id").text()'`]) expect([script, run(script)]).toEqual([script, "refused"]);
	expect(run("cat .zprofile")).toContain("PATH");
	expect(run("echo x > new; cat new")).toBe("x\n");
	expect(run("ps -o pid= -p $$").trim()).toMatch(/^\d+$/);
});
