/**
 * One repo's PR through a real GitLab, with scripted agents: red CI, a conflict and the merge.
 * It writes to a private project of whoever is signed in, and makes it when it is not there:
 * `bun test/forge/live-gitlab.ts <host> <name-test>`. It plays the person as well: it merges.
 */
import { rmSync } from "node:fs";
import { exec } from "../../src/exec.ts";
import { githubApi } from "../../src/forge/api.ts";
import { github } from "../../src/forge/github.ts";
import { gitlab, gitlabApi, type RawMerge } from "../../src/forge/gitlab.ts";
import { workspaces } from "../../src/git/workspace.ts";
import { issueLocks } from "../../src/intake/lock.ts";
import type { Effect } from "../../src/kernel/fact.ts";
import type { Story } from "../../src/kernel/story.ts";
import { world } from "../../src/world.ts";
import { APPROVE, BUILD, commitAll, git, RunSim, runSim, SPEC_DIR, write } from "../run/fixture.ts";
import { ONE_REPO } from "../sim.ts";

const [host, name] = process.argv.slice(2);
if (!host || !name || !/^[\w-]+-test$/.test(name)) throw new Error("give the host and the project's name; the name must end in -test, because main is written to");

const api = gitlabApi(exec, host);
const { username } = await api<{ username: string }>("GET", "user");
const slug = `${username}/${name}`;
const project = `projects/${encodeURIComponent(slug)}`;
const found = await api<{ visibility: string }>("GET", project).catch((error: unknown) => {
	if (/404/.test(String(error))) return null;
	throw error;
});
const { visibility } = found ?? (await api<{ visibility: string }>("POST", "projects", { name, visibility: "private" }));
if (visibility !== "private") throw new Error(`${slug} is ${visibility}; this test writes to private projects only`);
const pulls = gitlab(api);
if (!(await pulls.mayPropose(slug))) throw new Error(`GitLab says that ${username} may not push to ${slug}`);
console.log(`https://${host}/${slug}`, found ? "was there" : "made");

const CI = `test:
  image: alpine:latest
  script: ["grep -qx fixed ci.txt"]
  rules: [{ if: $CI_PIPELINE_SOURCE == "merge_request_event" }]
`;
/** GitLab would close the MR on this line, if it were sent as it is. */
const build = BUILD.replace("## Summary\n", "/close\n\n## Summary\n");
const { real, assignment } = await runSim(
	ONE_REPO,
	`case $run in
3-builder) echo fixed > ci.txt; ${build};;
5-builder) echo both > app.txt; ${build};;
*builder) echo bad > ci.txt; ${build};;
*) ${APPROVE};;
esac`,
);

const mate = real.at("mate", "home");
for (const kind of ["mate", "clone"] as const) {
	const at = real.at(kind, "home");
	await git(at, "remote", "set-url", "origin", `https://${host}/${slug}.git`);
	// For these two throwaway clones only: git signs in the way glab does.
	await git(at, "config", "--add", `credential.https://${host}.helper`, "");
	await git(at, "config", "--add", `credential.https://${host}.helper`, "!glab auth git-credential");
}
if (await git(mate, "ls-remote", "origin", "refs/heads/main")) {
	await git(mate, "fetch", "--quiet", "origin");
	await git(mate, "checkout", "--quiet", "-B", "main", "origin/main");
}
for (const old of [SPEC_DIR, "ci.txt"]) rmSync(`${mate}/${old}`, { recursive: true, force: true });
write(mate, "app.txt", "one\n");
write(mate, ".gitlab-ci.yml", CI);
write(mate, `${SPEC_DIR}/spec.md`, `# Login\n\n1. As a user I can log in.\n\nLive test of ${new Date().toISOString()}\n`);
await commitAll(mate, "start over for a live test");
await git(mate, "push", "--quiet", "origin", "HEAD:main");

const said = (line: string): void => console.log(`${new Date().toISOString().slice(11, 19)} ${line}`);
class Live extends RunSim {
	readonly world = world({ assignment: () => this.assignment, runs: this.runs, w: workspaces(git), forge: github(githubApi(exec)), pullsAt: () => pulls, locks: issueLocks(git, "live-test") });
	override observe = async (story: Story) => [...(await this.world.observe(story))];
	override perform = (story: Story, effect: Effect) => {
		said(effect.key);
		return this.world.perform(story, effect);
	};
}
const branch = `flywheel/${Math.floor(Date.now() / 1000)}-login`;
const sim = new Live(ONE_REPO, real, { ...assignment, branch, repos: assignment.repos.map((repo) => ({ ...repo, slug, gitlab: host })) });

let last = "";
const until = async (what: string, done: () => boolean): Promise<void> => {
	const giveUp = Date.now() + 6 * 60_000;
	while (true) {
		sim.now = Date.now();
		await sim.pass(1, 0);
		const now = JSON.stringify({ next: sim.next, seen: sim.story.seen.get("home")?.state });
		if (now !== last) said(`  ${(last = now)}`);
		if (done()) return;
		if (sim.stopped() || Date.now() > giveUp) throw new Error(`no ${what}: ${JSON.stringify(sim.story.stop)} ${sim.logs.join("; ")}`);
		await Bun.sleep(3000);
	}
};
const waitsForMerge = (): boolean => "wait" in sim.next && sim.next.wait.for === "merge";
const raw = async (): Promise<RawMerge> => api("GET", `${project}/merge_requests/${sim.story.prs.get("home")?.number}`);

await until("green MR", waitsForMerge);
const green = await raw();
if (green.draft || green.state !== "opened" || !green.description?.includes("/close")) throw new Error(`not as it should be: ${JSON.stringify(green).slice(0, 500)}`);
await real.mateCommits("home", "app.txt", "theirs\n");
await until("conflict", () => !waitsForMerge());
await until("green MR after the conflict", waitsForMerge);
await api("PUT", `${project}/merge_requests/${green.iid}/merge`, {});
await until("end", () => "over" in sim.next);
console.log(green.web_url, JSON.stringify(sim.next), "runs:", sim.story.runs.length, "facts:", sim.journal.read(sim.id).length, "logs:", sim.logs);
rmSync(real.root, { recursive: true, force: true });
