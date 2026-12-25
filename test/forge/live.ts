/**
 * One story through the real GitHub, with scripted agents: a question, red CI, a conflict and the merge.
 * It writes to a repo kept for this, so it is started by hand: `bun test/forge/live.ts <owner/name>`.
 * It plays the person as well: it answers, and it merges.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { exec } from "../../src/exec.ts";
import { githubApi } from "../../src/forge/api.ts";
import { github } from "../../src/forge/github.ts";
import { issueLocks } from "../../src/intake/lock.ts";
import { workspaces } from "../../src/git/workspace.ts";
import type { Effect } from "../../src/kernel/fact.ts";
import type { Story } from "../../src/kernel/story.ts";
import { world } from "../../src/world.ts";
import { ONE_REPO } from "../sim.ts";
import { APPROVE, BUILD, commitAll, git, RunSim, runSim, SPEC_DIR, write } from "../run/fixture.ts";

const slug = process.argv[2];
if (!slug?.endsWith("-test")) throw new Error("give the test repo as owner/name; its name must end in -test, because main is written to");

const WORKFLOW = `name: ci
on: pull_request
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: grep -qx fixed ci.txt
`;
const { real, assignment } = await runSim(
	ONE_REPO,
	`case $run in
1-builder) fw ask --question "Which colour should the button be?";;
4-builder) echo fixed > ci.txt; ${BUILD};;
6-builder) echo both > app.txt; ${BUILD};;
*builder) echo bad > ci.txt; ${BUILD};;
*) ${APPROVE};;
esac`,
);

// The clones are pointed at GitHub, and main there starts over with just the spec.
const mate = real.at("mate", "home");
for (const kind of ["mate", "clone"] as const) await git(real.at(kind, "home"), "remote", "set-url", "origin", `git@github.com:${slug}.git`);
if (await git(mate, "ls-remote", "origin", "refs/heads/main")) {
	await git(mate, "fetch", "--quiet", "origin");
	await git(mate, "checkout", "--quiet", "-B", "main", "origin/main");
}
for (const old of [SPEC_DIR, "ci.txt"]) rmSync(join(mate, old), { recursive: true, force: true });
write(mate, "app.txt", "one\n");
write(mate, ".github/workflows/ci.yml", WORKFLOW);
write(mate, `${SPEC_DIR}/spec.md`, `# Login\n\n1. As a user I can log in.\n\nLive test of ${new Date().toISOString()}\n`);
await commitAll(mate, "start over for a live test");
await git(mate, "push", "--quiet", "origin", "HEAD:main");

const api = githubApi(exec);
const issue = await api<{ number: number; html_url: string }>("POST", `repos/${slug}/issues`, { title: "Login", body: `The spec is \`${SPEC_DIR}/spec.md\`.` });
console.log(issue.html_url);
const branch = `flywheel/${issue.number}-login`;

class Live extends RunSim {
	readonly world = world({ assignment: () => this.assignment, runs: this.runs, w: workspaces(git), forge: github(api), pullsAt: () => github(api), locks: issueLocks(git, "live-test") });
	override observe = async (story: Story) => [...(await this.world.observe(story))];
	override perform = (story: Story, effect: Effect) => {
		console.log(`${new Date().toISOString().slice(11, 19)} ${effect.key}`);
		return this.world.perform(story, effect);
	};
}
const sim = new Live(ONE_REPO, real, {
	...assignment,
	branch,
	issue: { repo: slug, number: issue.number, url: issue.html_url },
	repos: assignment.repos.map((repo) => ({ ...repo, slug })),
});

let last = "";
const until = async (what: "answer" | "merge" | "over"): Promise<void> => {
	const giveUp = Date.now() + 6 * 60_000;
	while (true) {
		sim.now = Date.now();
		await sim.pass(1, 0);
		const { next } = sim;
		if (JSON.stringify(next) !== last) console.log(`${new Date().toISOString().slice(11, 19)}   ${(last = JSON.stringify(next))}`);
		if ("wait" in next ? next.wait.for === what : "over" in next && what === "over") return;
		if (sim.stopped() || Date.now() > giveUp) throw new Error(`no ${what}: ${JSON.stringify(sim.story.stop)} ${sim.logs.join("; ")}`);
		await Bun.sleep(3000);
	}
};
await until("answer");
await api("POST", `repos/${slug}/issues/${issue.number}/comments`, { body: "Blue" });
await until("merge");
await real.mateCommits("home", "app.txt", "theirs\n");
// GitHub needs a moment to notice that main has moved.
while ("wait" in sim.next && sim.next.wait.for === "merge") {
	sim.now = Date.now();
	await sim.pass(1, 0);
	await Bun.sleep(2000);
}
await until("merge");
const pr = sim.story.prs.get("home");
if (!pr) throw new Error("no PR");
await exec({ argv: ["gh", "pr", "merge", String(pr.number), "--repo", slug, "--merge"] });
await until("over");
console.log(pr.url, JSON.stringify(sim.next), "journal:", sim.journal.read(sim.id).length, "facts; logs:", sim.logs);
rmSync(real.root, { recursive: true, force: true });
