import { describe, expect, test } from "bun:test";
import { decide } from "../src/kernel/decide.ts";
import { fold } from "../src/kernel/story.ts";
import { tick } from "../src/kernel/tick.ts";
import { type Agent, finished, goodAgent, HUB, MINUTE, ONE_REPO, reviewed, Sim } from "./sim.ts";

const next = (sim: Sim) => decide(sim.story, sim.now);
const runs = (sim: Sim) => sim.story.runs.map((run) => `${run.role}:${run.cause.why}`);
const builderThen = (reviewer: Agent): Agent => (run, sim) => (run.role === "builder" ? finished(sim) : reviewer(run, sim));

describe("a story from issue to merge", () => {
	test("one repo", async () => {
		const sim = new Sim(ONE_REPO);
		await sim.pass(10);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.changes).toEqual([
			"run:1-builder",
			"say:handoff:1-builder",
			"run:2-reviewer",
			"say:review:2-reviewer",
			"push:home:v1.1",
			"open:home",
			"ready:home",
			"release:workspace:2",
			"release:story",
		]);
	});

	test("a hub: every push before any PR, home ready only after its members merged, references untouched", async () => {
		const sim = new Sim(HUB);
		await sim.pass(10);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.changes.slice(4)).toEqual([
			"push:api:v1",
			"push:app:v1",
			"push:home:v1.1",
			"open:api",
			"open:app",
			"open:home",
			"ready:api",
			"ready:app",
			"release:workspace:2",
			"ready:home",
			"release:story",
		]);
	});
});

describe("the watch dies at any write", () => {
	// A crash can let the merge overtake freeing the worktree; release:story then frees it as well.
	const settled = (sim: Sim) => sim.changes.filter((change) => !change.startsWith("release:workspace"));
	const eventful: Agent = (run, sim) => {
		if (run.role === "builder") return finished(sim);
		return reviewed(sim, run.run === "2-reviewer" ? [{ id: "R1", blocking: true }] : []);
	};
	for (const [name, repos] of [["one repo", ONE_REPO], ["a hub", HUB]] as const) {
		test(`${name}: the outside ends the same, with nothing done twice`, async () => {
			const calm = new Sim(repos, eventful);
			await calm.pass(20);
			expect(next(calm)).toEqual({ over: "merged" });
			const writes = calm.journal.appends;
			expect(writes).toBeGreaterThan(20);
			for (let at = 2; at <= writes; at++) {
				for (const when of ["before", "after"] as const) {
					const sim = new Sim(repos, eventful);
					sim.journal.crash = { at, when };
					await sim.pass(25);
					expect(sim.logs, `crash ${when} write ${at}`).toEqual([`${sim.id}: crash`]);
					expect(new Set(sim.changes).size, `crash ${when} write ${at}`).toBe(sim.changes.length);
					expect(settled(sim), `crash ${when} write ${at}`).toEqual(settled(calm));
				}
			}
		});
	}
});

describe("unreachable is not refused", () => {
	test("a forge that is down for a day pauses the story and costs nothing", async () => {
		const sim = new Sim(HUB);
		sim.down.add("api");
		await sim.pass(96, 15);
		expect(sim.story.stop).toBeNull();
		expect(next(sim)).toMatchObject({ wait: { for: "retry", error: "VPN is off" } });
		sim.down.clear();
		await sim.pass(10, 15);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.story.runs).toHaveLength(2);
	});

	test("time spent unreachable does not run out the CI clock", async () => {
		const sim = new Sim(ONE_REPO);
		sim.ci = () => "pending";
		await sim.pass(4);
		expect(next(sim)).toEqual({ wait: { for: "ci", repos: ["home"] } });
		sim.down.add("home");
		await sim.pass(10, 30);
		expect(next(sim)).toEqual({ wait: { for: "forge", repo: "home", cause: "VPN is off" } });
		sim.down.clear();
		await sim.pass();
		expect(next(sim)).toEqual({ wait: { for: "ci", repos: ["home"] } });
	});

	test("an effect refused three times stops the story and says why", async () => {
		const sim = new Sim(ONE_REPO);
		sim.refuse = (effect) => (effect.do === "push" ? "protected branch" : null);
		await sim.pass(10, 5);
		expect(sim.story.stop?.reason).toBe("push:home:v1.1 was refused 3 times: protected branch");
		expect(sim.changes.at(-1)).toBe("say:stop:1");
		sim.refuse = () => null;
		sim.record({ type: "resumed" });
		await sim.pass(10);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.story.runs).toHaveLength(2);
	});

	test("a story whose stop note is refused as well rests, stopped once", async () => {
		const sim = new Sim(ONE_REPO);
		sim.refuse = (effect) => (effect.do === "say" ? "issue is locked" : null);
		await sim.pass(20, 15);
		expect(sim.story.stops).toBe(1);
		expect(next(sim)).toMatchObject({ wait: { for: "dev" } });
	});

	test("a run that cannot start does not hold its place for ever", async () => {
		const sim = new Sim(ONE_REPO);
		sim.refuse = (effect) => (effect.do === "run" ? "no such model" : null);
		await sim.pass(10, 5);
		expect(sim.story.stop?.reason).toContain("no such model");
		expect(sim.story.runs.every((run) => run.end !== null)).toBe(true);
	});
});

describe("review", () => {
	test("findings go back to a builder, and the new work is reviewed again", async () => {
		const sim = new Sim(ONE_REPO, builderThen((run, s) => reviewed(s, run.run === "2-reviewer" ? [{ id: "R1", blocking: true }] : [{ id: "R2", blocking: false }])));
		await sim.pass(12);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "builder:findings", "reviewer:review"]);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("an approval of other content does not count", async () => {
		let slipped = false;
		const sim = new Sim(ONE_REPO, builderThen((_run, s) => {
			const round = reviewed(s);
			if (slipped || round.how !== "reviewed") return round;
			slipped = true;
			return { ...round, revision: { ...round.revision, content: "something else" } };
		}));
		await sim.pass(3);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "reviewer:review"]);
		expect(sim.changes.some((c) => c.startsWith("push"))).toBe(false);
	});

	test("the same finding open for three rounds stops; going on starts the count again", async () => {
		const sim = new Sim(ONE_REPO, builderThen((_run, s) => reviewed(s, [{ id: "R1", blocking: true }])));
		await sim.pass(20);
		expect(sim.story.stop?.reason).toBe("finding R1 is still open after 3 rounds");
		sim.record({ type: "resumed" });
		await sim.pass();
		expect(runs(sim).at(-1)).toBe("builder:findings");
	});

	test("rounds that never converge stop", async () => {
		let n = 0;
		const sim = new Sim(ONE_REPO, builderThen((_run, s) => reviewed(s, [{ id: `R${++n}`, blocking: true }])));
		await sim.pass(20);
		expect(sim.story.stop?.reason).toBe("review did not converge in 5 rounds");
	});

	test("ready-fast skips review on a first pass only", async () => {
		const fast: Agent = (run, sim) => (run.role === "builder" ? finished(sim, "ready-fast") : reviewed(sim));
		const sim = new Sim(ONE_REPO, fast);
		sim.ci = (_repo, sha) => (sha === "v1.0" ? "red" : "green");
		await sim.pass(6);
		expect(runs(sim)).toEqual(["builder:first", "builder:repair", "reviewer:review"]);
	});
});

describe("landing", () => {
	test("one run repairs every blocked repo, on the same PRs", async () => {
		const sim = new Sim(HUB);
		sim.personMerges = false;
		await sim.pass(6);
		for (const repo of ["api", "home"]) Object.assign(sim.prs.get(repo)?.open ?? {}, { merge: "conflict" });
		await sim.pass();
		expect(sim.story.runs.at(-1)?.cause).toEqual({
			why: "repair",
			repairs: [
				{ repo: "api", blocker: "conflict", failing: [] },
				{ repo: "home", blocker: "conflict", failing: [] },
			],
		});
		sim.personMerges = true;
		await sim.pass(10);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.changes.filter((c) => c.startsWith("open:"))).toHaveLength(3);
	});

	test("a member that merged is left alone while its sibling is repaired", async () => {
		const sim = new Sim(HUB);
		sim.personMerges = false;
		await sim.pass(6);
		const [api, app] = [sim.prs.get("api"), sim.prs.get("app")];
		if (!api || !app) throw new Error("no PRs");
		api.state = "merged";
		app.open.merge = "conflict";
		sim.personMerges = true;
		await sim.pass(12);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.changes.filter((c) => c.startsWith("push:api"))).toEqual(["push:api:v1"]);
		expect(sim.changes.filter((c) => c.startsWith("push:app"))).toEqual(["push:app:v1", "push:app:v2"]);
	});

	test("merged is final, even when its forge goes away afterwards", async () => {
		const sim = new Sim(HUB);
		sim.personMerges = false;
		await sim.pass(6);
		const api = sim.prs.get("api");
		if (api) api.state = "merged";
		await sim.pass();
		sim.down.add("api");
		sim.personMerges = true;
		await sim.pass(5);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("CI that stays red spends the retries, then stops", async () => {
		const sim = new Sim(ONE_REPO);
		sim.ci = () => "red";
		await sim.pass(20);
		expect(sim.story.stop?.reason).toBe("cannot merge as it is: home: checks; no retries left (2/2 used)");
	});

	test("CI that never shows up stops; going on resumes the wait without a new run", async () => {
		const sim = new Sim(ONE_REPO);
		sim.ci = () => "none";
		await sim.pass(20);
		expect(sim.story.stop?.reason).toStartWith("no CI showed up on the home PR in 10 minutes; if this repo has none");
		sim.record({ type: "resumed" });
		Object.assign(sim.prs.get("home")?.open ?? {}, { ci: "green" });
		await sim.pass(4);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.story.runs).toHaveLength(2);
	});

	test("a head Flywheel did not push stops the story", async () => {
		const sim = new Sim(ONE_REPO);
		sim.personMerges = false;
		await sim.pass(6);
		Object.assign(sim.prs.get("home")?.open ?? {}, { head: "someone-else" });
		await sim.pass(12);
		expect(sim.story.stop?.reason).toContain("not at v1.1 that Flywheel pushed");
	});

	test("closing the home PR ends the story; closing a member's stops it", async () => {
		for (const [repo, expected] of [["home", { over: "closed" }], ["api", { wait: { for: "dev", reason: "the api PR was closed without a merge" } }]] as const) {
			const sim = new Sim(HUB);
			sim.personMerges = false;
			await sim.pass(6);
			const pr = sim.prs.get(repo);
			if (pr) pr.state = "closed";
			await sim.pass(2);
			expect(next(sim)).toEqual(expected);
		}
	});
});

describe("builder outcomes", () => {
	test("a question waits, and its answer carries on the same session without costing a retry", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "1-builder" ? { how: "asked", question: "Which colour?" } : goodAgent(run, s)));
		await sim.pass(3);
		expect(next(sim)).toEqual({ wait: { for: "answer", run: "1-builder" } });
		sim.reply = "Blue";
		await sim.pass();
		expect(sim.launched.get("2-builder")?.effect).toMatchObject({ resumes: "1-builder", retry: false, cause: { why: "first" } });
		await sim.pass(10);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("lost runs are retried within the budget", async () => {
		const sim = new Sim(ONE_REPO, () => ({ how: "lost", why: "went silent" }));
		await sim.pass(10);
		expect(sim.story.runs).toHaveLength(3);
		expect(sim.story.stop?.reason).toBe("the builder was lost: went silent; no retries left (2/2 used)");
	});

	test("continue starts a fresh builder, up to the limit", async () => {
		const sim = new Sim(ONE_REPO, (_run, s) => finished(s, "continue"));
		await sim.pass(10);
		expect(sim.story.runs).toHaveLength(4);
		expect(sim.story.stop?.reason).toContain("handed over unfinished work 4 times");
	});

	test("blocked stops, and going on starts a builder", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "1-builder" ? finished(s, "blocked") : goodAgent(run, s)));
		await sim.pass(4);
		expect(sim.story.stop?.reason).toBe("the builder finished blocked: blocked summary");
		sim.record({ type: "resumed" });
		await sim.pass(10);
		expect(runs(sim)).toEqual(["builder:first", "builder:resumed", "reviewer:review"]);
		expect(next(sim)).toEqual({ over: "merged" });
	});
});

test("the cap holds over all stories, and work under way goes first", async () => {
	const sims = [1, 2, 3].map((n) => new Sim(ONE_REPO, goodAgent, `acme/home#${n}`));
	const of = (id: string): Sim => sims.find((s) => s.id === id) as Sim;
	let now = 1_000 * MINUTE;
	let most = 0;
	for (const sim of sims) sim.busy = true;
	const live = () => sims.filter((s) => s.story.runs.at(-1)?.end === null).length;
	const deps = {
		journal: { stories: () => sims.map((s) => s.id), read: (id: string) => of(id).journal.read(id), append: (id: string, f: never) => of(id).journal.append(id, f) },
		world: { observe: (s: { id: string }) => of(s.id).observe(s as never), perform: (s: { id: string }, e: never) => of(s.id).perform(s as never, e) },
		now: () => now,
		cap: 1,
		log: () => {},
	};
	for (let i = 0; i < 20; i++) {
		now += MINUTE;
		// The first run lasts five passes; nobody else may start meanwhile.
		if (i === 5) for (const sim of sims) sim.busy = false;
		await tick(deps);
		most = Math.max(most, live());
		if (i === 4) expect(sims.map((s) => s.story.runs.length)).toEqual([1, 0, 0]);
		if (i === 5) expect(sims.map((s) => s.story.runs.length)).toEqual([2, 0, 0]);
	}
	expect(most).toBe(1);
	expect(sims.map((s) => decide(s.story, now))).toEqual([{ over: "merged" }, { over: "merged" }, { over: "merged" }]);
});

test("a journal must begin with opened", () => {
	expect(() => fold([])).toThrow("starts with an opened fact");
});
