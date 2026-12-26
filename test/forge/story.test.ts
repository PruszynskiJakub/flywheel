import { afterAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { githubApi } from "../../src/forge/api.ts";
import { github } from "../../src/forge/github.ts";
import { issueLocks } from "../../src/intake/lock.ts";
import { workspaces } from "../../src/git/workspace.ts";
import type { Effect } from "../../src/kernel/fact.ts";
import type { Story } from "../../src/kernel/story.ts";
import type { World } from "../../src/kernel/tick.ts";
import { world } from "../../src/world.ts";
import { APPROVE, BUILD, git, RunSim, runSim } from "../run/fixture.ts";
import { ONE_REPO } from "../sim.ts";
import { FakeGitHub } from "./fake-github.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Everything real but the model and GitHub's servers. */
class ForgeSim extends RunSim {
	readonly github = new FakeGitHub((slug) => this.real.at("origin", slug.split("/")[1] as string));
	readonly world: World = world({ assignment: () => this.assignment, runs: this.runs, w: workspaces(git), forge: github(githubApi(this.github.exec)), pullsAt: () => github(githubApi(this.github.exec)), locks: issueLocks(git, "test") });
	override observe = async (story: Story) => [...(await this.world.observe(story))];
	override perform = (story: Story, effect: Effect) => this.world.perform(story, effect);

	async merge(): Promise<void> {
		await this.real.mergePr("home");
		Object.assign(this.pull, { merged: true, state: "closed" });
	}
	get pull() {
		return this.github.pulls[0] as FakeGitHub["pulls"][number];
	}
	/** As `until`, but waits for a retry take no time. */
	async to(done: () => boolean): Promise<void> {
		await this.until(() => {
			const { next } = this;
			if ("wait" in next && next.wait.for === "retry") this.now = Math.max(this.now, next.wait.until);
			return done();
		});
	}
	waitsFor = (what: string) => (): boolean => "wait" in this.next && this.next.wait.for === what;
}
async function start(script: string): Promise<ForgeSim> {
	const { real, assignment } = await runSim(ONE_REPO, script, { issue: { repo: "acme/home", number: 7, url: "https://github.com/acme/home/issues/7" } });
	roots.push(real.root);
	const sim = new ForgeSim(ONE_REPO, real, assignment);
	sim.github.issues.set(7, { title: "Login", state: "open", labels: [] });
	return sim;
}
const kinds = (sim: ForgeSim): string[] => sim.github.comments.map(({ body }) => /<!-- flywheel:say:(\w+:[\w-]+)@/.exec(body)?.[1] ?? "person");

test.concurrent("question, answer, red CI, repair, conflict, repair, merge", async () => {
	const sim = await start(`case $run in
1-builder) fw ask --question "Which colour?";;
4-builder) echo fixed > ci.txt; ${BUILD};;
6-builder) printf 'both\\n' > app.txt; ${BUILD};;
*builder) echo bad > ci.txt; ${BUILD};;
*) ${APPROVE};;
esac`);
	sim.github.checks = async (sha) => [{ name: "test", status: "completed", conclusion: (await git(sim.real.at("origin", "home"), "show", `${sha}:ci.txt`)) === "fixed" ? "success" : "failure", id: 5, app: { slug: "github-actions" }, details_url: "https://ci/5" }];
	sim.github.logs = () => `2026-01-02T03:04:05.123Z ci.txt is \x1b[31mbad\x1b[0m\n2026-01-02T03:04:06.123Z token ghp_${"a1B2c3D4e5F6".repeat(3)}\n2026-01-02T03:04:06.223Z ##[error]Process completed with exit code 1.\n2026-01-02T03:04:07.123Z Cleaning up\n`;
	sim.github.person("Please make it nice");
	await sim.to(sim.waitsFor("answer"));
	sim.github.person("Blue, says a stranger", "NONE");
	sim.github.person("Preview is up", "COLLABORATOR", "Bot");
	// Posted by the dev's own account, from another machine or an earlier story.
	sim.github.person("<!-- flywheel:say:stop:1@5 -->\nFlywheel stopped");
	await sim.pass(2);
	expect(sim.waitsFor("answer")()).toBe(true);
	sim.github.person("Red");
	await sim.to(() => sim.github.pulls.length > 0);
	expect(sim.read("2-builder", "stdin")).toContain("A: Red\n");
	expect(sim.pull).toMatchObject({ draft: true, title: "Login", base: "main" });
	expect(sim.pull.body).toContain("Closes #7");

	await sim.to(sim.waitsFor("merge"));
	expect(sim.read("4-builder", "stdin")).toContain("Failing checks on the home PR: test. What CI printed, each up to its error: `$FLYWHEEL_RUN_DIR/ci/home/test.log`.");
	expect(sim.read("4-builder", "stdin")).toContain("Read the end of each CI log first");
	expect(sim.read("4-builder", "ci/home/test.log")).toBe("test\nhttps://ci/5\n\nci.txt is bad\ntoken [a GitHub token, taken out]\n##[error]Process completed with exit code 1.\n");
	expect(sim.pull.draft).toBe(false);
	expect(sim.pull.body).toContain("CI is green");

	await sim.real.mateCommits("home", "app.txt", "theirs\n");
	await sim.pass();
	await sim.to(sim.waitsFor("merge"));
	expect(sim.read("6-builder", "stdin")).toContain("these files are in conflict: `app.txt`");
	expect(sim.has("6-builder", "ci")).toBe(false);

	await sim.merge();
	await sim.to(sim.over);
	expect(sim.next).toEqual({ over: "merged" });
	expect(sim.github.pulls).toHaveLength(1);
	expect(kinds(sim)).toEqual(["person", "question:1-builder", "person", "person", "stop:1", "person", "handoff:2-builder", "review:3-reviewer", "handoff:4-builder", "review:5-reviewer", "handoff:6-builder", "review:7-reviewer"]);
	expect(sim.logs).toEqual([]);
}, 60_000);

test.concurrent("when every write's answer is lost, nothing is done twice", async () => {
	const sim = await start(`case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	sim.github.losesReplies = true;
	await sim.to(sim.waitsFor("merge"));
	expect(sim.github.pulls).toHaveLength(1);
	expect(sim.pull.draft).toBe(false);
	expect(kinds(sim)).toEqual(["handoff:1-builder", "review:2-reviewer"]);
	expect(sim.github.writes.filter((write) => write.startsWith("open"))).toHaveLength(1);
	expect(sim.story.stop).toBeNull();
}, 60_000);

test.concurrent("GitHub out of reach: work goes on, waits, and picks up again", async () => {
	const sim = await start(`case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	sim.github.down = "error connecting to api.github.com";
	await sim.until(sim.waitsFor("retry"));
	expect(sim.story.runs[0]?.end?.how).toBe("finished");
	for (let i = 0; i < 10; i++) await sim.pass(1, 20);
	expect(sim.story.stop).toBeNull();
	sim.github.down = null;
	await sim.to(sim.waitsFor("merge"));

	sim.github.down = "gh: Bad credentials (HTTP 401)";
	await sim.pass();
	expect(sim.next).toMatchObject({ wait: { for: "forge", cause: expect.stringContaining("HTTP 401") } });
	sim.github.down = null;
	await sim.pass();
	expect(sim.waitsFor("merge")()).toBe(true);
}, 60_000);

test.concurrent("a story that stops says why on the issue", async () => {
	const sim = await start('fw finish --outcome blocked --summary "No access to the database" --next "Ask ops"');
	await sim.to(sim.waitsFor("dev"));
	expect(kinds(sim)).toEqual(["handoff:1-builder", "stop:1"]);
	expect(sim.github.comments[1]?.body).toContain("No access to the database");
	expect(sim.github.comments[0]?.body).toContain("| 1. As a user I can log in. | none |");
}, 60_000);

test.concurrent("closing the PR ends the story", async () => {
	const sim = await start(`case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	await sim.to(sim.waitsFor("merge"));
	sim.pull.state = "closed";
	await sim.to(sim.over);
	expect(sim.next).toEqual({ over: "closed" });
}, 60_000);
