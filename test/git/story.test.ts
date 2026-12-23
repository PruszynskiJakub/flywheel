import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathOf, type Workspace, workspaces } from "../../src/git/workspace.ts";
import { decide } from "../../src/kernel/decide.ts";
import type { Effect, RepoPlan } from "../../src/kernel/fact.ts";
import { isMerged, type Story } from "../../src/kernel/story.ts";
import { type Agent, HUB, ONE_REPO, Sim } from "../sim.ts";
import { commitAll, git, realRepos, write } from "./repos.ts";

const w = workspaces(git);
type Repos = Awaited<ReturnType<typeof realRepos>>;

/** The kernel over real git. Only the agents, the forge's opinion and the person stay simulated. */
class GitSim extends Sim {
	constructor(
		plans: readonly RepoPlan[],
		readonly real: Repos,
	) {
		super(plans, agentIn(real));
	}
	private ws(story: Story): Workspace {
		return { ...this.real.ws, sites: this.real.ws.sites.map((site) => ({ ...site, writable: site.writable && !isMerged(story, site.name) })) };
	}
	override async observe(story: Story) {
		const seen = await super.observe(story);
		for (const o of seen) if (o.type === "seen" && o.state.is === "merged" && !isMerged(story, o.repo)) await this.real.mergePr(o.repo);
		return seen;
	}
	override async perform(story: Story, effect: Effect) {
		const ws = this.ws(story);
		if (effect.do === "run") {
			await w.prepare(ws);
			if (effect.cause.why === "repair") for (const { repo } of effect.cause.repairs) await w.mergeBase(ws, repo);
		}
		if (effect.do === "push") await w.push(ws, effect.repo, effect.sha);
		if (effect.do === "release") await w.release(ws);
		return super.perform(story, effect);
	}
}

const agentIn = (real: Repos): Agent => async (run, sim) => {
	const story = sim.story;
	const ws = { ...real.ws, sites: real.ws.sites.map((s) => ({ ...s, writable: s.writable && !isMerged(story, s.name) })) };
	if (run.role === "reviewer") {
		await w.commit(ws, "home", { "spec/review.md": `reviewed in ${run.run}\n` }, "review round");
		return { how: "reviewed", open: [], revision: await w.revision(ws) };
	}
	for (const { name } of ws.sites.filter((s) => s.writable)) {
		const path = pathOf(ws, name);
		const mate = readFileSync(join(path, "app.txt"), "utf8").includes("theirs") ? "theirs and " : "";
		write(path, "app.txt", `${mate}ours\n`);
		if ((await git(path, "status", "--porcelain")) !== "") await commitAll(path, `work of ${run.run}`);
	}
	return { how: "finished", outcome: "ready", summary: "done", revision: await w.revision(ws) };
};

for (const [name, plans, writable, reads] of [
	["one repo", ONE_REPO, ["home"], []],
	["a hub", HUB, ["api", "app", "home"], ["guide"]],
] as const) {
	test.concurrent(`${name}: from issue to main on origin, through a conflict`, async () => {
		const real = await realRepos(writable, reads);
		try {
			const sim = new GitSim(plans, real);
			sim.personMerges = false;
			await sim.pass(6);
			await real.mateCommits("home", "app.txt", "theirs\n");
			Object.assign(sim.prs.get("home")?.open ?? {}, { merge: "conflict" });
			await sim.pass(4);
			sim.personMerges = true;
			await sim.pass(8);
			expect(sim.logs).toEqual([]);
			expect(decide(sim.story, sim.now)).toEqual({ over: "merged" });
			expect(await real.show("home", "main", "app.txt")).toBe("theirs and ours");
			for (const repo of writable) expect(await real.show(repo, "main", "app.txt")).toContain("ours");
			expect(await real.show("home", "main", "spec/review.md")).toBe("reviewed in 4-reviewer");
			expect(existsSync(real.ws.dir)).toBe(false);
		} finally {
			rmSync(real.root, { recursive: true, force: true });
		}
	}, 60_000);
}

test.concurrent("real git ends the same when the watch dies after any effect", async () => {
	const outcome = async (crashAt: number | null) => {
		const real = await realRepos(["home"]);
		try {
			const sim = new GitSim(ONE_REPO, real);
			if (crashAt !== null) sim.journal.crash = { at: crashAt, when: "before" };
			await sim.pass(12);
			expect(decide(sim.story, sim.now), `crash at write ${crashAt}`).toEqual({ over: "merged" });
			return {
				facts: sim.journal.read(sim.id),
				commits: await git(real.at("origin", "home"), "log", "--format=%s", "main"),
				app: await real.show("home", "main", "app.txt"),
			};
		} finally {
			rmSync(real.root, { recursive: true, force: true });
		}
	};
	const calm = await outcome(null);
	const afterEffects = calm.facts.flatMap((fact, i) => (fact.type === "done" && /^(run|push|release)/.test(fact.key) ? [i + 1] : []));
	expect(afterEffects.length).toBeGreaterThanOrEqual(4);
	// Each has its own repos, so they can run side by side.
	await Promise.all(
		afterEffects.map(async (at) => {
			const { commits, app } = await outcome(at);
			expect({ commits, app }, `crash at write ${at}`).toEqual({ commits: calm.commits, app: calm.app });
		}),
	);
}, 60_000);
