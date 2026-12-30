import { afterAll, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueLocks } from "../../src/intake/lock.ts";
import { notesOf } from "../../src/run/friction.ts";
import { runsOf } from "../../src/run/runs.ts";
import { logsText, statusText } from "../../src/view/status.ts";
import { APPROVE, BUILD, commitAll, git, SPEC_DIR, write } from "../run/fixture.ts";
import { inbox } from "../../src/intake/intake.ts";
import { OWN_TOKEN } from "../forge/fake-github.ts";
import { doctor, doctorText } from "../../src/view/doctor.ts";
import { watch, watching } from "../../src/watch.ts";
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
	// Nothing of the dev's own goes along.
	expect(args("1-builder")).toContain("--setting-sources\nproject\n");
	expect(readFileSync(join(runsOf(it.home, "acme/home#1"), "1-builder", "claude-settings.json"), "utf8")).toContain('"autoMemoryEnabled": false');

	await it.merge();
	// As when the base is not the default branch: GitHub leaves the issue open.
	Object.assign(it.github.issues.get(1) as object, { state: "open" });
	await it.until(() => "over" in it.next());
	expect(it.next()).toEqual({ over: "merged" });
	expect(it.github.issues.get(1)?.labels).toEqual(["bug"]);
	expect(await it.refs()).toEqual(["refs/heads/main"]);
	expect(it.github.issues.get(1)?.state).toBe("closed");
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
	writeFileSync(join(runsOf(it.home, "acme/home#1"), "1-builder", "friction.jsonl"), '{"role":"builder","note":"Slow tests"}\n');
	it.later(31 * 24 * 60);
	await it.pass(2);
	expect(readdirSync(runsOf(it.home, "acme/home#1"), { recursive: true })).toEqual(["1-builder", "1-builder/friction.jsonl"]);
	expect(notesOf(it.home, it.story()).map(({ note }) => note)).toEqual(["Slow tests"]);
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
	expect(it.logs.join()).toContain("`flywheel unlock acme/home 1` frees it");
	expect(await issueLocks(git, "me").held(clone)).toMatchObject([{ issue: 1, mine: false }]);
	// Only the holder can give it back.
	await issueLocks(git, "machine-third").release(it.real.at("clone", "home"), 1);
	expect(await it.refs()).toContain(LOCK);
	expect(doctorText(await doctor(it.home, it.exec))).toContain("acme/home#1 lock: held by another machine since 20");
	// A person says that the machine is gone.
	const mine = issueLocks(git, "machine-third");
	expect(await mine.breakOpen(it.real.at("clone", "home"), 1)).toMatchObject({ mine: false });
	expect(await mine.breakOpen(it.real.at("clone", "home"), 1)).toBeNull();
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

const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

test.concurrent("a live agent is ended by `flywheel stop`, and by closing the issue", async () => {
	const it = await start(`case $run in 2-builder) ${BUILD};; *builder) echo $$ > "$FLYWHEEL_RUN_DIR/me"; sleep 300;; *) ${APPROVE};; esac`);
	const at = (id: string, run: string): string => join(runsOf(it.home, id), run, "me");
	it.label();
	it.label(2);
	await it.spec(SPEC);
	await it.until(() => existsSync(at("acme/home#1", "1-builder")));
	const first = Number(readFileSync(at("acme/home#1", "1-builder"), "utf8"));
	expect(alive(first)).toBe(true);
	inbox(it.home).ask("acme/home", 1, "stop");
	await it.pass();
	expect(alive(first)).toBe(false);
	await it.pass();
	expect(it.waitsFor("dev")()).toBe(true);
	expect(it.comments("say:stop")[0]).toContain("you stopped it with `flywheel stop`");
	expect(it.story().runs).toHaveLength(1);
	it.ask();
	await it.until(it.waitsFor("merge"));
	expect(it.story().runs.map((run) => run.retry)).toEqual([false, false, false]);

	// Closed while the builder of a wish is at work.
	it.github.person("Flywheel: make it blue", "OWNER", "User", 1);
	it.rested();
	await it.until(() => existsSync(at("acme/home#1", "4-builder")));
	const second = Number(readFileSync(at("acme/home#1", "4-builder"), "utf8"));
	Object.assign(it.github.issues.get(1) as object, { state: "closed" });
	await it.pass();
	expect(alive(second)).toBe(false);
	expect(it.next()).toEqual({ over: "closed" });
	expect(await it.refs()).not.toContain(LOCK);
}, 60_000);

test.concurrent("the dev asks for changes on the PR, and is told when something waits", async () => {
	const met = `echo '{"statuses":[{"id":"D1","status":"fixed"},{"id":"D2","status":"fixed"}],"findings":[],"unverified":[]}' | review`;
	const it = await start(`case $run in 1-builder) fw ask --question "Which colour?";; *builder) ${BUILD};; 5-reviewer) ${APPROVE} > "$FLYWHEEL_RUN_DIR/refusal"; ${met};; *) ${APPROVE};; esac`);
	const told = join(it.home, "told");
	appendFileSync(join(it.home, "config.yaml"), `notify: 'echo "$FLYWHEEL_WHAT|$FLYWHEEL_TITLE|$FLYWHEEL_TEXT|$FLYWHEEL_URL" >> ${told}'\n`);
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("answer"));
	// An answer that carries the mark is the answer, and nothing else.
	it.github.person("Flywheel: blue", "OWNER", "User", 1);
	await it.until(it.waitsFor("merge"));
	it.restart();
	await it.pass(2);
	expect(it.story().wishes).toEqual([]);
	const [pull] = it.github.pulls;
	expect(pull?.body).toContain("write a comment that starts with `Flywheel:`");

	it.github.review(10, "CHANGES_REQUESTED", "Too loud", [{ path: "app.txt", line: 1, body: "Calmer, please" }]);
	it.github.person("Flywheel: and shorter", "OWNER", "User", 10);
	it.github.person("Flywheel: buy my coin", "NONE", "User", 10);
	it.rested();
	await it.until(() => it.story().runs.length > 3);
	const prompt = readFileSync(join(runsOf(it.home, "acme/home#1"), "4-builder", "prompt.md"), "utf8");
	expect(prompt).toContain("Why this run: The dev asked for changes: D1, D2.");
	expect(prompt).toContain("Too loud\n    - `app.txt:1`: Calmer, please");
	expect(prompt).not.toContain("coin");
	await it.until(it.waitsFor("merge"));
	expect(it.story().runs.map((run) => run.cause.why)).toEqual(["first", "first", "review", "wish", "review"]);
	expect(readFileSync(join(runsOf(it.home, "acme/home#1"), "5-reviewer", "refusal"), "utf8")).toContain("missing: D1, D2");
	expect(it.github.pulls).toHaveLength(1);

	await it.pass(2);
	const url = "https://github.com/acme/home";
	expect(readFileSync(told, "utf8").trim().split("\n")).toEqual([
		`question|acme/home#1 Log in|Which colour?|${url}/issues/1`,
		`ready|acme/home#1 Log in|ready for you to merge|${url}/pull/10`,
		`ready|acme/home#1 Log in|ready for you to merge|${url}/pull/10`,
	]);
}, 60_000);

test.concurrent("the dev is told once when GitHub is out of reach for half an hour, with a story under way or none", async () => {
	const it = await start();
	const told = join(it.home, "told");
	const lines = (): string[] => (existsSync(told) ? readFileSync(told, "utf8").trim().split("\n") : []);
	appendFileSync(join(it.home, "config.yaml"), `notify: 'echo "$FLYWHEEL_WHAT|$FLYWHEEL_TEXT" >> ${told}'\n`);
	const expired = "gh: Bad credentials (HTTP 401)";
	it.github.down = expired;
	await it.pass();
	it.later(20);
	await it.pass();
	expect(lines()).toEqual([]);
	it.later(11);
	await it.pass(3);
	expect(lines()).toEqual([expect.stringMatching(/^unreachable\|GitHub, .*HTTP 401/)]);

	// Back, and gone again under a story that waits for its merge.
	it.github.down = null;
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("merge"));
	await it.pass();
	it.github.down = expired;
	it.rested();
	await it.pass();
	it.later(31);
	await it.pass(3);
	it.later(60);
	await it.pass(2);
	expect(lines().map((line) => line.split("|")[0])).toEqual(["unreachable", "ready", "unreachable"]);
	expect([...it.story().told].filter((about) => about.startsWith("unreachable:"))).toHaveLength(1);
}, 60_000);

test.concurrent("a story that only waits for a merge is looked at every five minutes, and at once after a restart", async () => {
	const it = await start();
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("merge"));
	const asked: string[] = [];
	const { exec } = it;
	it.exec = (request) => (request.argv.some((arg) => /pulls\/10$|issues\/1$|graphql/.test(arg)) && asked.push(request.argv.join(" ")), exec(request));
	const looks = async (minutes: number): Promise<boolean> => {
		asked.length = 0;
		it.later(minutes);
		await it.pass();
		return asked.length > 0;
	};
	await looks(5);
	expect([await looks(1), await looks(1), await looks(2), await looks(1), await looks(1)]).toEqual([false, false, false, true, false]);
	it.restart();
	expect([await looks(0), await looks(1)]).toEqual([true, false]);

	// CI runs again: that is no rest.
	it.github.checks = async () => [{ name: "test", status: "in_progress", conclusion: null } as never];
	expect([await looks(5), await looks(0), await looks(0)]).toEqual([true, true, true]);
}, 60_000);

test.concurrent("a token of this machine gets into no comment and no push", async () => {
	const it = await start(`case $run in *builder) echo "${OWN_TOKEN}" > leak.txt; ${BUILD};; *) ${APPROVE};; esac`);
	// The agent's own check asks the real gh, which has another token: this is the check at the push.
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("retry"));
	it.later(5);
	await it.pass();
	it.later(5);
	await it.until(it.waitsFor("dev"));
	expect(it.story().stop?.reason).toContain("leak.txt holds a token that this machine uses");
	expect(it.github.pulls).toEqual([]);
	expect(await it.refs()).not.toContain("refs/heads/flywheel/1-login");
	expect(JSON.stringify([it.github.comments, it.journal.read("acme/home#1"), it.logs])).not.toContain(OWN_TOKEN);
}, 60_000);

test.concurrent("a broken config stops nothing that is under way, and starts nothing new", async () => {
	const it = await start("sleep 30");
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("run"));
	const file = join(it.home, "config.yaml");
	const good = readFileSync(file, "utf8");
	writeFileSync(file, `${good}cpa: 3\n`);
	await it.real.mateCommits("home", ".agents/flywheel.yaml", "roles: { builder: [strong], reviewer: [fast] }\nchekcs: []\n");
	it.label(2);
	await it.pass(3);
	for (const line of ["work goes on with the machine config as it was before", "acme/home: work under way goes on with the config as it was before"]) expect(it.logs.filter((l) => l === line)).toHaveLength(1);
	expect(it.logs.join("\n")).toContain("cpa");
	expect(it.logs.join("\n")).not.toContain("acme/home#2");
	// The time limits still hold.
	it.later(61);
	await it.pass();
	expect(it.story().runs[0]?.end).toMatchObject({ how: "lost", why: "it ran out of time" });
	// And the next run starts, for which the repo's config is needed.
	await it.pass();
	expect(existsSync(join(runsOf(it.home, "acme/home#1"), "2-builder", "run.json"))).toBe(true);
}, 60_000);

test.concurrent("nothing new starts on a full disk, and a request is kept until there is room", async () => {
	const it = await start();
	await it.spec(SPEC);
	it.github.issues.set(1, { title: "Log in", state: "open", labels: [] });
	it.free = 2;
	it.ask();
	await it.pass(2);
	expect(it.journal.stories()).toEqual([]);
	expect(it.logs.filter((line) => line.includes("only 2.0% of the disk is free"))).toHaveLength(1);
	it.free = 50;
	await it.until(it.waitsFor("run"));
	// What is under way goes on.
	it.free = 2;
	await it.until(it.waitsFor("merge"));
}, 60_000);

test.concurrent("the fake agent does nothing in a run that is not its own, such as the one that these tests are run in", async () => {
	const it = await start(BUILD);
	const outer = mkdtempSync(join(tmpdir(), "flywheel-outer-3-builder"));
	roots.push(outer);
	const repo = it.real.at("mate", "home");
	const before = await git(repo, "rev-parse", "HEAD");
	// As for a builder of Flywheel itself, who runs this file: its run is in the environment, and its repo is where it stands.
	const inside: typeof it.exec = (request) => it.exec({ ...request, cwd: request.cwd ?? repo, env: { ...(request.env ?? process.env), FLYWHEEL_RUN_DIR: outer } });
	const said = doctorText(await doctor(it.home, inside));
	const started = await inside({ argv: [join(it.real.root, "fake-claude"), "--print"] });
	expect(await git(repo, "rev-parse", "HEAD")).toBe(before);
	expect(await git(repo, "status", "--porcelain")).toBe("");
	expect(readdirSync(outer)).toEqual([]);
	expect(said).toContain("ok    claude: fake");
	expect(started).toMatchObject({ code: 1, stderr: "this is not a run of the fake agent's own\n" });
}, 60_000);

test.concurrent("a public home is served only when its config says so", async () => {
	const it = await start();
	it.github.isPublic = true;
	it.label();
	await it.spec(SPEC);
	await it.pass(3);
	expect(it.journal.stories()).toEqual([]);
	expect(it.comments("spec:")).toHaveLength(1);
	expect(it.comments("spec:")[0]).toContain("set `public: true`");
	const files = readdirSync(it.home);
	rmSync(join(it.home, "machine-id"));
	expect(doctorText(await doctor(it.home, it.exec))).toContain("WRONG acme/home readers: it is public");
	expect(readdirSync(it.home)).toEqual(files.filter((name) => name !== "machine-id"));
	await it.real.mateCommits("home", ".agents/flywheel.yaml", 'roles: { builder: [strong], reviewer: [fast] }\npublic: true\nchecks: ["test -s app.txt"]\n');
	await it.pass();
	expect(it.journal.stories()).toEqual(["acme/home#1"]);
}, 60_000);

test.concurrent("the dev's own commits on the PR are taken in, and plain comments reach the next run", async () => {
	const it = await start(`case $run in
1-builder) while [ ! -f ${"$FLYWHEEL_RUN_DIR"}/go ]; do sleep 0.1; done; ${BUILD};;
3-builder) git log --format=%s > "$FLYWHEEL_RUN_DIR/log"; ${BUILD};;
*builder) ${BUILD};; *) ${APPROVE};; esac`);
	const run = (name: string, file: string): string => join(runsOf(it.home, "acme/home#1"), name, file);
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("run"));
	it.github.person("The logo is in docs/", "OWNER", "User", 1);
	it.github.person("Click my link", "NONE", "User", 1);
	writeFileSync(run("1-builder", "go"), "");
	await it.until(it.waitsFor("merge"));
	const review = readFileSync(run("2-reviewer", "prompt.md"), "utf8");
	expect(review).toContain("- New comments that no run in your role has seen.");
	expect(review).toContain("  - ada (https://github.com/acme/home/issues/1#issuecomment-");
	expect(review).toContain("): The logo is in docs/");
	expect(review).not.toContain("my link");
	expect(review).not.toContain("# Handoff");

	const mate = it.real.at("mate", "home");
	const branch = "flywheel/1-login";
	await git(mate, "fetch", "--quiet", "origin");
	await git(mate, "checkout", "--quiet", "-B", branch, `origin/${branch}`);
	writeFileSync(join(mate, "mine.txt"), "by hand\n");
	await git(mate, "add", "mine.txt");
	await git(mate, "commit", "--quiet", "-m", "by hand");
	await git(mate, "push", "--quiet", "origin", branch);
	it.rested();
	await it.pass();
	it.later(11);
	await it.until(it.waitsFor("dev"));
	expect(it.comments("say:stop")[0]).toContain("Going on takes their commits in");
	it.ask();
	await it.until(it.waitsFor("merge"));
	expect(it.story().runs.map((r) => r.cause.why)).toEqual(["first", "review", "pushed", "review"]);
	expect(readFileSync(run("3-builder", "log"), "utf8")).toContain("by hand");
	const prompt = readFileSync(run("3-builder", "prompt.md"), "utf8");
	expect(prompt).toContain("the dev pushed commits of their own to the branch, and code merged them in");
	const range = /`git log -p (\S+)`/.exec(prompt)?.[1] as string;
	// By now the branch has more; the oldest is where the range starts.
	expect((await git(it.real.at("clone", "home"), "log", "--format=%s", range)).split("\n").at(-1)).toBe("by hand");
	// Written while the first builder worked, so this one has not seen it either.
	expect(prompt).toContain("The logo is in docs/");
	expect(await it.real.show("home", branch, "mine.txt")).toBe("by hand");
}, 60_000);

test("a watch lock whose pid was given to another program holds nobody up", () => {
	const home = mkdtempSync(join(tmpdir(), "flywheel-lock-"));
	roots.push(home);
	const file = join(home, "watch.lock");
	writeFileSync(file, `${process.pid}\n`);
	expect(watching(home)).toBe(process.pid);
	const old = new Date(Date.now() - 86_400_000);
	utimesSync(file, old, old);
	expect(watching(home)).toBeNull();
});

test.concurrent("a branch that someone pushed to stays after the merge", async () => {
	const it = await start();
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("merge"));
	await it.merge();
	const mate = it.real.at("mate", "home");
	await git(mate, "checkout", "--quiet", "-B", "late", "origin/flywheel/1-login");
	await git(mate, "commit", "--quiet", "--allow-empty", "-m", "late");
	await git(mate, "push", "--quiet", "origin", "late:flywheel/1-login");
	await it.until(() => "over" in it.next());
	expect(await it.refs()).toEqual(["refs/heads/flywheel/1-login", "refs/heads/main"]);
}, 60_000);

test.concurrent("an issue is taken only when an agent can start on it", async () => {
	const it = await start(`case $run in *builder) while [ ! -f ${"$FLYWHEEL_RUN_DIR"}/go ]; do sleep 0.1; done; fw ask --question "Which colour?";; *) ${APPROVE};; esac`);
	appendFileSync(join(it.home, "config.yaml"), "cap: 1\n");
	it.label();
	await it.spec(SPEC);
	await it.until(it.waitsFor("run"));
	it.label(2);
	const mate = it.real.at("mate", "home");
	await git(mate, "checkout", "--quiet", "-B", "spec/2-login", "origin/spec/1-login");
	await git(mate, "mv", SPEC_DIR, ".agents/specs/2-login");
	await git(mate, "commit", "--quiet", "-m", "spec 2");
	await git(mate, "push", "--quiet", "origin", "spec/2-login");
	await it.pass(3);
	expect(it.journal.stories()).toEqual(["acme/home#1"]);
	expect(await it.refs()).not.toContain("refs/flywheel/locks/2");
	expect(it.logs.filter((line) => line.includes("acme/home#2: there is room for 1 agents and all of it is taken"))).toHaveLength(1);
	// A story that waits for the dev needs no room.
	writeFileSync(join(runsOf(it.home, "acme/home#1"), "1-builder", "go"), "");
	await it.until(() => it.journal.stories().includes("acme/home#2"));
	expect(it.waitsFor("answer")()).toBe(true);
	await it.until(it.waitsFor("run", "acme/home#2"));
	writeFileSync(join(runsOf(it.home, "acme/home#2"), "1-builder", "go"), "");
}, 60_000);

test.concurrent("`flywheel status` tells of issues not taken yet, of GitHub out of reach, and of a broken config", async () => {
	const it = await start();
	const gh = join(it.real.root, "gh");
	const answers = (script: string): void => writeFileSync(gh, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
	const config = join(it.home, "config.yaml");
	writeFileSync(config, readFileSync(config, "utf8").replace("bins: {", `bins: { gh: ${gh},`));
	const status = async (): Promise<string> => new Response(Bun.spawn([process.execPath, join(import.meta.dir, "../../src/cli.ts"), "status"], { env: { ...process.env, FLYWHEEL_HOME: it.home }, stdout: "pipe" }).stdout).text();
	const issue = (number: number, title: string) => ({ number, title, html_url: "u", state: "open", labels: [{ name: "flywheel" }] });
	answers(`cat <<'E'\n${JSON.stringify([[issue(1, "Log in"), issue(2, "Log out"), { ...issue(3, "A PR"), pull_request: {} }]])}\nE`);
	await it.pass();
	it.journal.append("acme/home#1", { type: "opened", story: "acme/home#1", home: "home", repos: [{ name: "home", access: "changes", after: [], ci: true }], limits: { retries: 2, continues: 3, reviewRounds: 5, sameFindingRounds: 3, ciMinutes: 60, silentMinutes: 10 }, at: Date.now() });
	const text = await status();
	expect(text).toContain("acme/home#2  Log out\n    labelled, not taken yet");
	expect(text).not.toMatch(/Log in|A PR|BROKEN/);

	answers("echo 'error connecting to api.github.com' >&2; exit 1");
	const out = await status();
	expect(out).toContain("New issues of acme/home are not shown: GitHub, ");
	expect(out).toContain("acme/home#1");

	await it.real.mateCommits("home", ".agents/flywheel.yaml", "chekcs: []\n");
	await git(it.real.at("clone", "home"), "fetch", "--quiet", "origin");
	const broken = await status();
	expect(broken).toContain("THE CONFIG OF acme/home IS BROKEN, so nothing new starts there:");
	expect(broken).toContain("chekcs");
}, 60_000);

test.concurrent("a repo that takes long to prepare holds up nobody; a stop and a closed issue end it", async () => {
	const it = await start(`case $FLYWHEEL_RUN_DIR in */home-2/*) spec=.agents/specs/2-login;; esac; case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	const exec = it.exec;
	/** Stories whose clone never gets done. */
	const stuck = ["home-1"];
	let hanging = 0;
	it.exec = async (request) => {
		if (!stuck.some((name) => request.argv.some((arg) => arg.includes(`/stories/acme/${name}/`))) || !request.argv.includes("--update-shallow")) return exec(request);
		hanging++;
		try {
			return await exec({ ...request, argv: ["sleep", "120"] });
		} finally {
			hanging--;
		}
	};
	const quickUntil = async (done: () => boolean): Promise<void> => {
		const giveUp = Date.now() + 40_000;
		while (!done()) {
			if (Date.now() > giveUp) throw new Error(`still waiting; ${it.logs.join("\n")}`);
			await it.quickPass();
			await Bun.sleep(60);
		}
	};
	it.label();
	it.label(2);
	await it.spec(SPEC);
	const mate = it.real.at("mate", "home");
	await git(mate, "checkout", "--quiet", "-B", "spec/2-login", "origin/main");
	write(mate, ".agents/specs/2-login/spec.md", SPEC);
	await commitAll(mate, "spec");
	await git(mate, "push", "--quiet", "origin", "spec/2-login");
	await quickUntil(() => hanging === 1);
	await quickUntil(it.waitsFor("merge", "acme/home#2"));
	expect(hanging).toBe(1);
	expect(it.logs.filter((line) => line === "acme/home#1 run:1-builder")).toHaveLength(1);
	expect(statusText([it.story()], it.now() + 5 * 60_000)).toContain("preparing a builder for 5m");

	// Stopped: its git ends, and no agent starts.
	inbox(it.home).ask("acme/home", 1, "stop");
	await it.quickPass();
	expect(hanging).toBe(0);
	expect(it.waitsFor("dev")()).toBe(true);
	expect(existsSync(join(runsOf(it.home, "acme/home#1"), "1-builder"))).toBe(false);

	// Closed while the next one is prepared.
	it.ask();
	await quickUntil(() => hanging === 1);
	Object.assign(it.github.issues.get(1) as object, { state: "closed" });
	await it.quickPass();
	expect(hanging).toBe(0);
	expect(it.next()).toEqual({ over: "closed" });
}, 60_000);

test.concurrent("the watch records a launch when it happens, not a pass later", async () => {
	const it = await start("sleep 60");
	it.label();
	await it.spec(SPEC);
	const stop = new AbortController();
	// Between two passes are 30 seconds.
	const going = watch({ home: it.home, exec: it.exec }, false, stop.signal);
	const giveUp = Date.now() + 25_000;
	while (Date.now() < giveUp && !(it.journal.stories().length > 0 && it.story().done.has("run:1-builder"))) await Bun.sleep(50);
	const { done, runs } = it.story();
	const context = JSON.parse(readFileSync(join(runsOf(it.home, it.story().id), "1-builder", "run.json"), "utf8")) as { startedAt: number };
	inbox(it.home).ask("acme/home", 1, "stop");
	stop.abort();
	await going;
	expect(runs).toHaveLength(1);
	expect((done.get("run:1-builder") ?? Number.POSITIVE_INFINITY) - context.startedAt).toBeLessThan(10_000);
	// Ends the agent.
	await it.pass();
}, 60_000);
