import { describe, expect, test } from "bun:test";
import { decide, onlyToMerge } from "../src/kernel/decide.ts";
import type { Recorded } from "../src/kernel/fact.ts";
import { fold, launchedAt } from "../src/kernel/story.ts";
import { outOfReach } from "../src/notify.ts";
import { type Load, oneByOne, outage, readAll, tick } from "../src/kernel/tick.ts";
import { type Agent, finished, goodAgent, HUB, LIMITS, MINUTE, ONE_REPO, reviewed, Sim } from "./sim.ts";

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

describe("a large spec is sliced first", () => {
	/** Slices, sent back once; then the work, sent back once. */
	const slicing: Agent = (run, sim) => {
		if (run.role === "builder") return finished(sim, ["1-builder", "3-builder"].includes(run.run) ? "sliced" : "ready");
		return reviewed(sim, ["2-reviewer", "6-reviewer"].includes(run.run) ? [{ id: run.run, blocking: true }] : []);
	};
	test("the slices are reviewed, mended and approved before anything is built, and nothing is pushed until the work is approved too", async () => {
		const sim = new Sim(ONE_REPO, slicing);
		await sim.pass(20);
		expect(next(sim)).toEqual({ over: "merged" });
		expect(sim.story.runs.map((run) => run.cause)).toEqual([
			{ why: "first" },
			{ why: "review", slices: true },
			{ why: "findings", ids: ["2-reviewer"], slices: true },
			{ why: "review", slices: true },
			{ why: "slices" },
			{ why: "review" },
			{ why: "findings", ids: ["6-reviewer"] },
			{ why: "review" },
		]);
		expect(sim.changes.findIndex((change) => change.startsWith("push:"))).toBeGreaterThan(sim.changes.indexOf("run:8-reviewer"));
	});

	test("ready-fast does not skip the review of work that was sliced", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.role === "builder" ? finished(s, run.run === "1-builder" ? "sliced" : "ready-fast") : reviewed(s)));
		await sim.pass(12);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "builder:slices", "reviewer:review"]);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("a builder that is lost while it builds from slices is replaced by one that builds from them", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "3-builder" ? { how: "lost", why: "it ran out of time" } : run.role === "builder" ? finished(s, run.run === "1-builder" ? "sliced" : "ready") : reviewed(s)));
		await sim.pass(14);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "builder:slices", "builder:slices", "reviewer:review"]);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("slices that are never right stop at the same limit as work", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.role === "builder" ? finished(s, "sliced") : reviewed(s, [{ id: "R1", blocking: true }])));
		await sim.pass(20);
		expect(sim.story.stop?.reason).toBe("finding R1 is still open after 3 rounds");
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

	test("how long something is out of reach counts from the first time, whatever the words, and not while it only refuses", async () => {
		const sim = new Sim(ONE_REPO);
		sim.ci = () => "pending";
		await sim.pass(4);
		expect(outOfReach(sim.story, sim.now)).toBeNull();
		const since = sim.now;
		for (const cause of ["timed out", "HTTP 401"]) {
			sim.record({ type: "seen", repo: "home", state: { is: "unreachable", cause } });
			sim.now += 20 * MINUTE;
		}
		expect(outOfReach(sim.story, sim.now)).toEqual({ since, why: "HTTP 401" });

		const down = new Sim(ONE_REPO);
		down.down.add("home");
		await down.pass(4);
		const began = outOfReach(down.story, down.now)?.since as number;
		await down.pass(40);
		expect(outOfReach(down.story, down.now)).toEqual({ since: began, why: "VPN is off" });

		const refused = new Sim(ONE_REPO);
		refused.refuse = (effect) => (effect.do === "push" ? "protected branch" : null);
		await refused.pass(3);
		expect(next(refused)).toMatchObject({ wait: { for: "retry" } });
		expect(outOfReach(refused.story, refused.now)).toBeNull();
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

	test("a clean-up that is refused for good rests as well, until the dev says to go on", async () => {
		const sim = new Sim(ONE_REPO);
		let tries = 0;
		sim.refuse = (effect) => (effect.key === "release:story" ? `issue is gone (${++tries})` : null);
		await sim.pass(60, 15);
		expect(tries).toBeLessThan(8);
		expect(sim.logs).toEqual([]);
		expect(next(sim)).toMatchObject({ wait: { for: "dev", reason: expect.stringContaining("issue is gone") } });
		sim.refuse = () => null;
		sim.record({ type: "resumed" });
		await sim.pass();
		expect(next(sim)).toEqual({ over: "merged" });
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

	test("an agent that stopped without a word is asked once, in its session, and that costs no retry", async () => {
		const silent = { how: "lost", why: "it stopped", silent: true } as const;
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "1-builder" ? silent : goodAgent(run, s)));
		await sim.pass(12);
		expect(sim.launched.get("2-builder")?.effect).toMatchObject({ cause: { why: "first" }, resumes: "1-builder", retry: false });
		expect(next(sim)).toEqual({ over: "merged" });

		const mute = new Sim(ONE_REPO, () => silent);
		await mute.pass(20);
		expect(mute.story.runs.map((run) => [run.resumes, run.retry])).toEqual([[null, false], ["1-builder", false], [null, true], ["3-builder", false], [null, true], ["5-builder", false]]);
		expect(mute.story.stop?.reason).toContain("no retries left");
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

describe("the dev steps in", () => {
	const work = (sha: string) => ({ title: "t", branch: "b", slot: 1, issue: { repo: "acme/home", number: 1, url: "" }, spec: { dir: "d", branch: "spec/1", sha, stories: [] } });

	test("a spec changed after approval is built before anything ships", async () => {
		const sim = new Sim(ONE_REPO);
		sim.ci = () => "none";
		await sim.pass(20);
		expect(sim.story.stop?.reason).toStartWith("no CI showed up");
		sim.record({ type: "resumed", work: work("new") });
		sim.ci = () => "green";
		await sim.pass(10);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "builder:respec", "reviewer:review"]);
		expect(sim.branches.get("home")).toBe("v2.2");
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("commits that someone pushed stop the story, and going on takes them in and has them reviewed", async () => {
		const sim = new Sim(ONE_REPO);
		sim.personMerges = false;
		await sim.pass(6);
		expect(next(sim)).toMatchObject({ wait: { for: "merge" } });
		const pr = sim.prs.get("home") as { open: { head: string } };
		pr.open.head = "theirs";
		await sim.pass(12);
		expect(sim.story.stop?.reason).toContain("Going on takes their commits in");
		sim.record({ type: "resumed" });
		await sim.pass();
		expect(sim.story.runs.at(-1)?.cause).toEqual({ why: "pushed", repos: ["home"] });
		await sim.pass(4);
		sim.personMerges = true;
		await sim.pass(6);
		expect(runs(sim).slice(2)).toEqual(["builder:pushed", "reviewer:review"]);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("going on while the forge still shows an older push of ours is no push by someone else", async () => {
		const sim = new Sim(ONE_REPO);
		sim.personMerges = false;
		await sim.pass(6);
		sim.record({ type: "wished", from: "a", text: "Blue" });
		await sim.pass(2);
		sim.record({ type: "stopped", reason: "x", by: "dev" });
		sim.record({ type: "resumed" });
		expect(sim.story.wanted).toBeNull();
	});

	test("a wish for a PR that is ready sends it back to a builder, on the same PR", async () => {
		const sim = new Sim(ONE_REPO);
		sim.personMerges = false;
		await sim.pass(6);
		expect(next(sim)).toMatchObject({ wait: { for: "merge" } });
		sim.record({ type: "wished", from: "a", text: "Make it blue" });
		sim.record({ type: "wished", from: "b", text: "And round" });
		await sim.pass();
		expect(sim.story.runs.at(-1)?.cause).toEqual({ why: "wish", ids: ["D1", "D2"] });
		expect(sim.story.wishes.map((wish) => wish.after)).toEqual([2, 2]);
		await sim.pass(4);
		sim.personMerges = true;
		await sim.pass(10);
		expect(runs(sim).slice(2)).toEqual(["builder:wish", "reviewer:review"]);
		expect(sim.changes.filter((change) => change.startsWith("open:"))).toHaveLength(1);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("a wish that comes while a reviewer works is built before its approval ships", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => {
			if (run.run === "2-reviewer") s.record({ type: "wished", from: "a", text: "Blue" });
			return goodAgent(run, s);
		});
		await sim.pass(12);
		expect(runs(sim)).toEqual(["builder:first", "reviewer:review", "builder:wish", "reviewer:review"]);
		expect(sim.changes.filter((change) => change.startsWith("push:"))).toEqual(["push:home:v2.2"]);
	});

	test("a wish wakes a story that stopped, and a lost builder is replaced by one with the same wish", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "1-builder" ? finished(s, "blocked") : run.run === "2-builder" ? { how: "lost", why: "died" } : goodAgent(run, s)));
		await sim.pass(4);
		expect(sim.story.stop).not.toBeNull();
		sim.record({ type: "wished", from: "a", text: "Skip that part" });
		await sim.pass(10);
		expect(runs(sim)).toEqual(["builder:first", "builder:wish", "builder:wish", "reviewer:review"]);
	});

	test("a story stopped in the middle of a run rests, and goes on without paying for it", async () => {
		const sim = new Sim(ONE_REPO);
		sim.busy = true;
		await sim.pass(2);
		sim.record({ type: "stopped", reason: "you stopped it", by: "dev" });
		await sim.pass(3);
		expect(sim.story.runs.map((run) => run.end?.how)).toEqual(["lost"]);
		expect(next(sim)).toEqual({ wait: { for: "dev", reason: "you stopped it" } });
		sim.busy = false;
		sim.record({ type: "resumed" });
		await sim.pass(10);
		expect(sim.story.runs.map((run) => run.retry)).toEqual([false, false, false]);
		expect(next(sim)).toEqual({ over: "merged" });
	});
});

describe("agents that die before they do anything", () => {
	const dead = { how: "lost", why: "Please run /login", early: true } as const;

	test("cost no retry, however long it takes, and are started less and less often", async () => {
		let broken = true;
		const sim = new Sim(ONE_REPO, (run, s) => (broken ? dead : goodAgent(run, s)));
		await sim.pass(240);
		expect(sim.story.stop).toBeNull();
		expect(next(sim)).toMatchObject({ wait: { for: "agents", error: "Please run /login" } });
		// 1, 2, 4 and 8 minutes, then every 15.
		expect(sim.story.runs.length).toBeWithin(15, 21);
		broken = false;
		await sim.pass(30);
		expect(next(sim)).toEqual({ over: "merged" });
	});

	test("a retry that dies like that is not counted, and an answer still goes to its session", async () => {
		const sim = new Sim(ONE_REPO, (run, s) => (run.run === "1-builder" ? { how: "asked", question: "?" } : ["2-builder", "3-builder", "4-builder"].includes(run.run) ? dead : goodAgent(run, s)));
		sim.reply = "Blue";
		await sim.pass(20);
		expect(sim.launched.get("5-builder")?.effect).toMatchObject({ resumes: "1-builder", retry: false });
		expect(next(sim)).toEqual({ over: "merged" });
	});

	/** Several stories on one machine. */
	const machine = (sims: readonly Sim[], cap = 6) => {
		const of = (id: string): Sim => sims.find((s) => s.id === id) as Sim;
		let now = 1_000 * MINUTE;
		const deps = {
			journal: { stories: () => sims.map((s) => s.id), read: (id: string) => of(id).journal.read(id), append: (id: string, f: never) => of(id).journal.append(id, f) },
			world: { observe: (s: { id: string }) => of(s.id).observe(s as never), perform: (s: { id: string }, e: never) => of(s.id).perform(s as never, e) },
			now: () => now,
			cap,
			log: () => {},
		};
		return {
			pass: async (times: number) => {
				for (let i = 0; i < times; i++) {
					now += MINUTE;
					await tick(deps);
				}
			},
			trouble: () => outage(sims.map((s) => s.story), now),
		};
	};

	test("one agent at a time tries whether it is over; then all go on", async () => {
		let broken = true;
		const sims = [1, 2, 3, 4].map((n) => new Sim(ONE_REPO, (run, s) => (broken ? dead : goodAgent(run, s)), `acme/home#${n}`));
		const all = machine(sims);
		await all.pass(60);
		const started = sims.reduce((n, s) => n + s.story.runs.length, 0);
		expect(started).toBeLessThan(16);
		expect(all.trouble()).toMatchObject({ why: "Please run /login", probing: expect.any(Boolean) });
		broken = false;
		await all.pass(40);
		expect(all.trouble()).toBeNull();
		expect(sims.map(next)).toEqual(sims.map(() => ({ over: "merged" })));
	});

	test("a story whose own agents always die does not hold up the others", async () => {
		const bad = new Sim(ONE_REPO, () => dead, "acme/home#1");
		const good = [2, 3].map((n) => new Sim(ONE_REPO, goodAgent, `acme/home#${n}`));
		// One place only: the bad one has been here longest, and must not take it again and again.
		await machine([bad, ...good], 1).pass(40);
		expect(good.map(next)).toEqual([{ over: "merged" }, { over: "merged" }]);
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

describe("stories are looked at side by side", () => {
	const several = (count: number) => {
		const sims = Array.from({ length: count }, (_, i) => new Sim(ONE_REPO, goodAgent, `acme/home#${i + 1}`));
		const of = (id: string): Sim => sims.find((sim) => sim.id === id) as Sim;
		const journal = {
			stories: () => sims.map((sim) => sim.id),
			read: (id: string) => of(id).journal.read(id),
			append: (id: string, fact: Recorded) => of(id).journal.append(id, fact),
		};
		return { sims, of, journal };
	};

	test("one whose forge does not answer holds up only itself", async () => {
		const { sims: [slow, quick], of, journal } = several(2) as { sims: [Sim, Sim] } & ReturnType<typeof several>;
		for (const sim of [slow, quick]) await sim.pass();
		const again = Promise.withResolvers<void>();
		const next = tick({
			journal,
			world: {
				observe: async (story) => (story.id === slow.id && (await again.promise), of(story.id).observe(story)),
				perform: (story, effect) => of(story.id).perform(story, effect),
			},
			now: () => slow.now,
			cap: 6,
			log: () => {},
		});
		await Bun.sleep(5);
		expect(quick.changes).toContain("say:handoff:1-builder");
		expect(slow.changes).not.toContain("say:handoff:1-builder");
		again.resolve();
		await next;
		expect(slow.changes).toContain("say:handoff:1-builder");
	});

	test("a few at a time, and only one is moved on at a time", async () => {
		const { sims, of, journal } = several(10);
		const most = { looks: 0, moves: 0 };
		const under = { looks: 0, moves: 0 };
		const during = async <T>(what: keyof typeof under, work: () => Promise<T>): Promise<T> => {
			most[what] = Math.max(most[what], ++under[what]);
			await Bun.sleep(1);
			return work().finally(() => under[what]--);
		};
		for (let i = 0; i < 8; i++) {
			for (const sim of sims) sim.now += MINUTE;
			await tick({
				journal,
				world: { observe: (story) => during("looks", () => of(story.id).observe(story)), perform: (story, effect) => during("moves", () => of(story.id).perform(story, effect)) },
				now: () => (sims[0] as Sim).now,
				cap: 20,
				log: () => {},
			});
		}
		expect(sims.map((sim) => next(sim))).toEqual(sims.map(() => ({ over: "merged" })));
		expect(most).toEqual({ looks: 4, moves: 1 });
	});

	test("what is done one by one goes on after a failure", async () => {
		const line = oneByOne();
		const said: string[] = [];
		const results = await Promise.allSettled([line(async () => (await Bun.sleep(5), said.push("a"))), line(async () => Promise.reject(new Error("no"))), line(async () => said.push("c"))]);
		expect(results.map(({ status }) => status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
		expect(said).toEqual(["a", "c"]);
	});
});

test("only to merge: green, in no conflict, and nothing else to do", async () => {
	const sim = new Sim(ONE_REPO);
	sim.personMerges = false;
	await sim.pass();
	expect(onlyToMerge(sim.story, sim.now)).toBe(false);
	await sim.pass(6);
	expect(onlyToMerge(sim.story, sim.now)).toBe(true);
	const { open } = sim.prs.get("home") as { open: { ci: string; merge: string } };
	const when = async (change: Partial<typeof open>): Promise<boolean> => {
		Object.assign(open, { ci: "green", merge: "clean" }, change);
		await sim.pass();
		return onlyToMerge(sim.story, sim.now);
	};
	expect(await when({ ci: "pending" })).toBe(false);
	expect(await when({ merge: "unknown" })).toBe(false);
	expect(await when({})).toBe(true);
	sim.record({ type: "stopped", reason: "enough" });
	expect(onlyToMerge(sim.story, sim.now)).toBe(false);
});

describe("a busy machine", () => {
	const idle: Load = { busy: 20, freeMemory: 70 };
	/** Three new stories, looked at every half minute. `starts`: how many agents have been started by then. */
	const machine = (load: () => Load, busyPercent?: number) => {
		const sims = [1, 2, 3].map((n) => new Sim(ONE_REPO, goodAgent, `acme/home#${n}`));
		const of = (id: string): Sim => sims.find((s) => s.id === id) as Sim;
		for (const sim of sims) sim.busy = true;
		const logs: string[] = [];
		let asked = 0;
		let now = sims[0]?.now ?? 0;
		const deps = {
			journal: { stories: () => sims.map((s) => s.id), read: (id: string) => of(id).journal.read(id), append: (id: string, f: never) => of(id).journal.append(id, f) },
			world: { observe: (s: { id: string }) => of(s.id).observe(s as never), perform: (s: { id: string }, e: never) => of(s.id).perform(s as never, e) },
			now: () => now,
			cap: 6,
			...(busyPercent === undefined ? {} : { busyPercent }),
			load: async () => (asked++, load()),
			log: (line: string) => void logs.push(line),
		};
		const starts = async (passes: number): Promise<number> => {
			for (let i = 0; i < passes; i++) {
				now += MINUTE / 2;
				await tick(deps);
			}
			return sims.reduce((n, s) => n + s.story.runs.length, 0);
		};
		return { starts, logs, asked: () => asked };
	};

	test("agents start one after the other, so that each shows in the load first", async () => {
		const all = machine(() => idle);
		const seen = [];
		for (let i = 0; i < 6; i++) seen.push(await all.starts(1));
		expect(seen).toEqual([1, 1, 2, 2, 3, 3]);
		expect(all.logs).toContain("no agent starts for now: another agent has only just started");
		// Nobody wants to start any more, so nothing is measured.
		const before = all.asked();
		await all.starts(5);
		expect(all.asked()).toBe(before);
	});

	test("none starts while it is busy or short of memory, and one does when that is over", async () => {
		for (const [bad, why] of [[{ busy: 95, freeMemory: 70 }, "this machine is busy"], [{ busy: 20, freeMemory: 5 }, "this machine is short of memory"]] as const) {
			let is: Load = bad;
			const all = machine(() => is);
			expect(await all.starts(10)).toBe(0);
			expect(new Set(all.logs)).toEqual(new Set([`no agent starts for now: ${why}`]));
			is = { busy: 80, freeMemory: null };
			expect(await all.starts(1)).toBe(1);
		}
	});

	test("one goes ahead after ten quiet minutes, and then the next after ten more; 100 holds nobody back", async () => {
		const all = machine(() => ({ busy: 100, freeMemory: 70 }));
		const seen = [];
		for (let i = 0; i < 6; i++) seen.push(await all.starts(10));
		expect(seen).toEqual([0, 1, 1, 2, 2, 3]);
		const free = machine(() => ({ busy: 100, freeMemory: 1 }), 100);
		expect(await free.starts(1)).toBe(3);
		expect(free.asked()).toBe(0);
	});
});

test("a journal must begin with opened", () => {
	expect(() => fold([])).toThrow("starts with an opened fact");
});

test("a fact of a newer Flywheel is an error in its own story and hides no other", () => {
	const sim = new Sim(ONE_REPO);
	const newer = "acme/home#2";
	sim.journal.append(newer, { type: "opened", story: newer, home: "home", repos: ONE_REPO, limits: LIMITS, at: 1 });
	sim.journal.append(newer, { type: "paused", at: 2 } as unknown as Recorded);
	const { stories, broken } = readAll(sim.journal);
	expect(stories.map(({ id }) => id)).toEqual([sim.id]);
	expect(broken).toEqual([{ id: newer, why: `${newer}: this version of Flywheel does not know the fact "paused"` }]);
});

describe("a run that takes a while to prepare", () => {
	const slowSims = (count: number, slow: number, agent: Agent = goodAgent) =>
		Array.from({ length: count }, (_, i) => Object.assign(new Sim(ONE_REPO, agent, `acme/home#${i + 1}`), { slow }));
	/** One watch over all of them. */
	const together = (sims: readonly Sim[], cap = 6) => {
		const of = (id: string): Sim => sims.find((sim) => sim.id === id) as Sim;
		return async (times = 1): Promise<void> => {
			for (let i = 0; i < times; i++) {
				for (const sim of sims) sim.now += MINUTE;
				await tick({
					journal: { stories: () => sims.map((sim) => sim.id), read: (id) => of(id).journal.read(id), append: (id, fact) => of(id).journal.append(id, fact) },
					world: { observe: (story) => of(story.id).observe(story), perform: (story, effect) => of(story.id).perform(story, effect) },
					now: () => sims[0]?.now ?? 0,
					cap,
					log: () => {},
				});
			}
		};
	};

	test("nothing is recorded until it is there, and others go on meanwhile", async () => {
		const [slow, quick] = [...slowSims(1, 1_000), new Sim(ONE_REPO, goodAgent, "acme/home#2")] as [Sim, Sim];
		const pass = together([slow, quick]);
		await pass(1);
		const facts = slow.journal.read(slow.id).length;
		await pass(20);
		expect(next(quick)).toEqual({ over: "merged" });
		expect(slow.journal.read(slow.id)).toHaveLength(facts);
		expect(slow.story.pending).toMatchObject({ tries: 0, effect: { key: "run:1-builder" } });
		slow.slow = 0;
		await pass(20);
		expect(next(slow)).toEqual({ over: "merged" });
	});

	test("the watch dies at any write: nothing is done twice", async () => {
		const calm = Object.assign(new Sim(HUB), { slow: 2 });
		await calm.pass(40);
		expect(next(calm)).toEqual({ over: "merged" });
		for (let at = 2; at <= calm.journal.appends; at++) {
			for (const when of ["before", "after"] as const) {
				const sim = Object.assign(new Sim(HUB), { slow: 2 });
				sim.journal.crash = { at, when };
				await sim.pass(45);
				expect(next(sim), `crash ${when} write ${at}`).toEqual({ over: "merged" });
				expect(new Set(sim.changes).size, `crash ${when} write ${at}`).toBe(sim.changes.length);
			}
		}
	});

	test("it has a place of its own", async () => {
		const sims = slowSims(3, 1_000);
		await together(sims, 2)(10);
		expect(sims.map((sim) => sim.story.runs.length)).toEqual([1, 1, 0]);
	});

	test("it says nothing about whether agents can work, and its age counts from the launch", async () => {
		const sims = slowSims(4, 4, () => ({ how: "lost", why: "Please run /login", early: true }));
		await together(sims)(60);
		expect(sims.reduce((n, sim) => n + sim.story.runs.length, 0)).toBeLessThan(16);

		const [sim] = slowSims(1, 5) as [Sim];
		sim.busy = true;
		await sim.pass(4);
		const [run] = sim.story.runs;
		expect(run && launchedAt(sim.story, run)).toBeNull();
		await sim.pass(4);
		expect(run && (launchedAt(sim.story, run) ?? 0) - run.startedAt).toBe(5 * MINUTE);
	});

	test("the PR is closed meanwhile: the story ends, and the run never starts", async () => {
		const sim = new Sim(ONE_REPO, goodAgent);
		sim.ci = () => "red";
		for (let i = 0; i < 20 && sim.prs.size === 0; i++) await sim.pass(1);
		sim.slow = 1_000;
		await sim.pass(3);
		const { pending } = sim.story;
		expect(pending?.effect).toMatchObject({ do: "run", cause: { why: "repair" } });
		Object.assign(sim.prs.get("home") as object, { state: "closed" });
		await sim.pass(3);
		expect(next(sim)).toEqual({ over: "closed" });
		expect([...sim.launched.keys()]).not.toContain(pending?.effect.do === "run" ? pending.effect.run : "");
	});

	test("an older journal, where the start failed after the end was known, can still be read", () => {
		const sim = new Sim(ONE_REPO);
		sim.record({ type: "intended", effect: { key: "run:1-builder", do: "run", run: "1-builder", role: "builder", cause: { why: "first" }, retry: false, resumes: null } });
		sim.record({ type: "ended", run: "1-builder", end: { how: "lost", why: "gone" } });
		sim.record({ type: "failed", key: "run:1-builder", kind: "refused", error: "no config" });
		expect(sim.story.pending).toBeNull();
		expect(sim.story.runs[0]?.end).toMatchObject({ why: "gone" });
	});
});
