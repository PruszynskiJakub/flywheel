import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { issueLocks } from "../../src/intake/lock.ts";
import { runsOf } from "../../src/run/runs.ts";
import { logsText, statusText } from "../../src/view/status.ts";
import { APPROVE, BUILD, git, SPEC_DIR } from "../run/fixture.ts";
import { SPEC, watched } from "./fixture.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});
const start = async (script = `case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`) => {
	const it = await watched(script);
	roots.push(it.real.root);
	return it;
};
const LOCK = "refs/flywheel/locks/1";

test.concurrent("a label starts a story; the merge ends it and cleans up; a new label starts another", async () => {
	const it = await start();
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("run"));
	expect(await it.refs()).toContain(LOCK);
	await it.until(it.waitsFor("merge"));
	expect(statusText([it.story()], it.now())).toContain("Log in\n    READY FOR YOU TO MERGE  https://github.com/acme/home/pull/10");
	expect(it.github.pulls[0]).toMatchObject({ branch: "flywheel/1-login", title: "Log in", draft: false });
	// The reviewer prefers another executor than the builder's.
	const args = (run: string) => readFileSync(join(runsOf(it.home, "acme/home#1"), run, "args"), "utf8");
	expect([args("1-builder").includes("\nbig\n"), args("2-reviewer").includes("\nsmall\n")]).toEqual([true, true]);

	await it.merge();
	await it.until(() => "over" in it.next());
	expect(it.next()).toEqual({ over: "merged" });
	expect(it.github.issues.get(1)?.labels).toEqual(["bug"]);
	expect(await it.refs()).toEqual(["refs/heads/flywheel/1-login", "refs/heads/main"]);
	expect(await it.real.show("home", "main", `${SPEC_DIR}/spec.md`)).toBe(SPEC.trimEnd());
	await it.pass(2);
	expect(it.journal.stories()).toEqual(["acme/home#1"]);

	it.label();
	await it.spec(SPEC.replace("A form.", "A better form."));
	await it.until(it.waitsFor("run", "acme/home#1~2"));
	expect(it.story("acme/home#1~2").work).toMatchObject({ branch: "flywheel/1-login-2", slot: 1 });

	// Old runs go; what is known about the story stays.
	expect(existsSync(runsOf(it.home, "acme/home#1"))).toBe(true);
	await it.until(it.waitsFor("merge", "acme/home#1~2"));
	it.later(31 * 24 * 60);
	await it.pass();
	expect(existsSync(runsOf(it.home, "acme/home#1"))).toBe(false);
	expect(existsSync(runsOf(it.home, "acme/home#1~2"))).toBe(true);
	expect(it.story().runs).toHaveLength(2);
}, 60_000);

test.concurrent("a spec that is not ready is refused once per version, and starts when it is fixed", async () => {
	const it = await start();
	it.label();
	await it.pass(2);
	it.restart();
	await it.pass(2);
	expect(it.comments("spec:")).toHaveLength(1);
	expect(it.comments("spec:")[0]).toContain("push it on a branch `spec/1-<slug>`");
	await it.spec("# Login\n");
	await it.pass(2);
	expect(it.comments("spec:")).toHaveLength(2);
	expect(it.comments("spec:")[1]).toContain("`## User Stories` is missing");
	expect(await it.refs()).not.toContain(LOCK);
	await it.spec(SPEC, "spec/1-other");
	await it.pass();
	expect(it.comments("spec:")[2]).toContain("more than one spec branch");
	await it.spec(null, "spec/1-other");
	await it.spec(SPEC);
	await it.pass();
	expect(it.journal.stories()).toEqual(["acme/home#1"]);
}, 60_000);

test.concurrent("a command starts without a label, and goes on after a stop with the changed spec", async () => {
	const it = await start(`case $run in
1-builder) prove; commit proof; fw finish --outcome too-big --summary "Two features in one" --next "Slice it";;
2-builder) fw finish --outcome ready --summary s --next n > "$FLYWHEEL_RUN_DIR/refusal"; ${BUILD};;
*) ${APPROVE};;
esac`);
	it.github.issues.set(1, { title: "Log in", state: "open", labels: [] });
	it.github.stale.add(1);
	await it.spec(SPEC);
	await it.pass();
	it.github.stale.clear();
	expect(it.journal.stories()).toEqual([]);
	it.ask();
	await it.until(it.waitsFor("dev"));
	expect(it.comments("say:stop")[0]).toContain("`flywheel run acme/home 1`");
	expect(statusText([it.story()], it.now())).toContain("STOPPED: the builder finished too-big");
	const before = it.story().runs.length;
	await it.pass(3);
	expect(it.story().runs).toHaveLength(before);

	// A broken spec does not go on.
	await it.spec("# Login\n");
	it.ask();
	await it.pass(2);
	expect(it.waitsFor("dev")()).toBe(true);
	expect(it.comments("spec:")).toHaveLength(1);

	const smaller = SPEC.replace("I can log in.", "I can log in with a password.");
	await it.spec(smaller);
	it.ask();
	await it.until(it.waitsFor("merge"));
	const run = join(runsOf(it.home, "acme/home#1"), "2-builder");
	// What was proven for the old spec does not count for the new one.
	expect(readFileSync(join(run, "refusal"), "utf8")).toContain("no evidence: #1");
	expect(it.github.pulls[0]?.body).toContain("1. As a user I can log in with a password. **pass**");
	expect(await git(it.real.at("origin", "home"), "show", `flywheel/1-login:${SPEC_DIR}/spec.md`)).toBe(smaller.trimEnd());
	expect(logsText(it.story(), it.now(), (r) => join(runsOf(it.home, "acme/home#1"), r.id))).toContain("1-builder  first  0m  finished too-big: Two features in one");
}, 60_000);

test.concurrent("an issue that another machine holds is left alone", async () => {
	const it = await start();
	it.label();
	await it.spec(SPEC);
	const theirs = issueLocks(git, "machine-other");
	const clone = it.real.at("mate", "home");
	expect(await theirs.take(clone, 1)).toBe(true);
	expect(await theirs.take(clone, 1)).toBe(true);
	await it.pass(2);
	expect(it.journal.stories()).toEqual([]);
	expect(it.logs.filter((line) => line.includes("another machine"))).toHaveLength(1);
	// Only the holder can give it back.
	await issueLocks(git, "machine-third").release(it.real.at("clone", "home"), 1);
	expect(await it.refs()).toContain(LOCK);
	await theirs.release(clone, 1);
	await it.pass();
	expect(it.journal.stories()).toEqual(["acme/home#1"]);
}, 60_000);

test.concurrent("closing the issue ends the story and keeps the spec", async () => {
	const it = await start('fw ask --question "Which colour?"');
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("answer"));
	expect(statusText([it.story()], it.now())).toContain("WAITS FOR YOUR ANSWER on the issue: Which colour?");
	Object.assign(it.github.issues.get(1) as object, { state: "closed" });
	await it.until(() => "over" in it.next());
	expect(it.next()).toEqual({ over: "closed" });
	expect(await it.refs()).toEqual(["refs/heads/main", "refs/heads/spec/1-login"]);
	expect(it.github.issues.get(1)?.labels).toEqual(["bug"]);
}, 60_000);

test.concurrent("two stories at once get their own ports, and one repo's trouble is told once", async () => {
	const it = await start("sleep 20");
	it.label();
	it.label(2);
	await it.spec(SPEC);
	await it.spec(SPEC, "spec/2-login");
	await it.pass(2);
	expect(it.logs.filter((line) => line.startsWith("acme/home#2 cannot start"))).toHaveLength(1);
	const mate = it.real.at("mate", "home");
	await git(mate, "checkout", "--quiet", "spec/2-login");
	await git(mate, "mv", SPEC_DIR, ".agents/specs/2-login");
	await git(mate, "commit", "--quiet", "-m", "spec 2");
	await git(mate, "push", "--quiet", "origin", "spec/2-login");
	await it.pass();
	expect(it.journal.stories().map((id) => it.story(id).work?.slot)).toEqual([1, 2]);
	expect(readFileSync(join(runsOf(it.home, "acme/home#2"), "1-builder", "prompt.md"), "utf8")).toContain("3010 to 3019");
	it.later(100);
	await it.pass();
}, 60_000);

test.concurrent("a repo without CI stops the story once, and a changed config lets it go on", async () => {
	const it = await start();
	it.github.checks = async () => [];
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("ci"));
	it.later(11);
	await it.until(it.waitsFor("dev"));
	expect(it.story().stop?.reason).toContain("set `ci: false`");
	await it.real.mateCommits("home", ".agents/flywheel.yaml", "roles: { builder: [strong], reviewer: [fast] }\nci: false\n");
	it.ask();
	await it.until(it.waitsFor("merge"));
	expect(it.story().runs).toHaveLength(2);
}, 60_000);
