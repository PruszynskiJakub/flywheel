import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropRuns, notesOf } from "../../src/run/friction.ts";
import { runDirOf, runsOf } from "../../src/run/runs.ts";
import { frictionText, outcomeOf, statsText } from "../../src/view/stats.ts";
import { type Agent, finished, goodAgent, HUB, MINUTE, ONE_REPO, reviewed, Sim } from "../sim.ts";

const home = mkdtempSync(join(tmpdir(), "flywheel-stats-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const outcome = (sim: Sim) => outcomeOf(sim.journal.read(sim.id), sim.now);
const after = async (agent: Agent, passes = 12, repos = ONE_REPO, id?: string): Promise<Sim> => {
	const sim = new Sim(repos, agent, id);
	await sim.pass(passes);
	return sim;
};

test("a story that went by itself", async () => {
	expect(outcome(await after(goodAgent))).toEqual({ id: "acme/home#1", is: "merged", toPr: 4 * MINUTE, handsOff: true, rounds: 1, questions: 0, stops: 0 });
	expect(outcome(await after((_, sim) => finished(sim, "ready-fast")))).toMatchObject({ handsOff: true, rounds: 0 });
	expect(outcome(await after(goodAgent, 2))).toMatchObject({ is: "open", toPr: null, handsOff: null });
});

test("in a hub the first PR that is ready counts, not the home's, which waits for people", async () => {
	const sim = new Sim(HUB);
	sim.personMerges = false;
	await sim.pass(30);
	expect(outcome(sim)).toMatchObject({ is: "open", toPr: 4 * MINUTE, handsOff: true });
});

test("a question or a stop on the way is no hands-off story; one after the PR was ready is", async () => {
	const asks = new Sim(ONE_REPO, (run, sim) => (run.run === "1-builder" ? { how: "asked", question: "Blue?" } : goodAgent(run, sim)));
	await asks.pass(3);
	expect(outcome(asks)).toMatchObject({ toPr: null, handsOff: false, questions: 1 });
	asks.reply = "yes";
	await asks.pass(12);
	expect(outcome(asks)).toMatchObject({ is: "merged", handsOff: false });

	const stops = await after((run, sim) => (run.run === "1-builder" ? finished(sim, "blocked") : goodAgent(run, sim)), 4);
	expect(outcome(stops)).toMatchObject({ handsOff: false, stops: 1 });

	const late = new Sim(ONE_REPO);
	late.personMerges = false;
	await late.pass(8);
	late.record({ type: "stopped", reason: "the dev said so", by: "dev" });
	expect(outcome(late)).toMatchObject({ handsOff: true, stops: 1 });
});

test("only rounds about the work, and only those before the PR was ready, count", async () => {
	const agent: Agent = (run, sim) => {
		if (run.role === "builder") return finished(sim, run.run === "1-builder" ? "sliced" : "ready");
		return reviewed(sim, run.run === "4-reviewer" ? [{ id: "R1", blocking: true }] : []);
	};
	const sim = new Sim(ONE_REPO, agent);
	sim.personMerges = false;
	await sim.pass(16);
	expect(outcome(sim).rounds).toBe(2);
	sim.record({ type: "wished", from: "home/comment:1", text: "calmer" });
	await sim.pass(8);
	expect(sim.story.runs.at(-1)?.role).toBe("reviewer");
	expect(outcome(sim).rounds).toBe(2);
});

test("per project, with how many stories each number is about, and the notes", async () => {
	expect(statsText([], [])).toBe("No stories yet, so there is nothing to count.");
	const one = await after(goodAgent);
	const fast = await after((_, sim) => finished(sim, "ready-fast"), 12, ONE_REPO, "acme/home#2");
	const young = await after(goodAgent, 1, ONE_REPO, "acme/other#1");
	for (const [sim, note] of [[one, "Slow\n  tests"], [fast, "No docs"]] as const) {
		const dir = runDirOf(home, sim.id, "1-builder");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "friction.jsonl"), `${JSON.stringify({ role: "builder", note })}\n{"role":"bui`);
		writeFileSync(join(dir, "agent.log"), "much");
	}
	mkdirSync(runDirOf(home, one.id, "2-reviewer"), { recursive: true });
	mkdirSync(runDirOf(home, young.id, "1-builder"), { recursive: true });
	const notes = (): ReturnType<typeof notesOf> => [one, fast, young].flatMap((sim) => notesOf(home, sim.story));
	expect(statsText([one, fast, young].map(outcome), notes())).toBe(`acme/home
    stories        2 taken: 2 merged, 0 closed, 0 open
    hands-off      2 of 2 came to a PR with no question and no stop
    asked you      0 times
    stopped        0 times
    review rounds  1.0 on average, over 1 story; 1 came to a PR without a review
    time to a PR   4m in the middle, from 3m to 4m
    friction       2 notes, see \`flywheel friction acme/home\`
    Fewer than 10 stories: too few to tell whether a change helped.

acme/other
    stories        1 taken: 0 merged, 0 closed, 1 open
    hands-off      none has come to a PR yet
    asked you      0 times
    stopped        0 times
    review rounds  none
    time to a PR   none has come to one yet
    friction       no notes
    Fewer than 10 stories: too few to tell whether a change helped.`);
	const listed = "acme/home\n  1970-01-01  #1  1-builder\n      Slow tests\n  1970-01-01  #2  1-builder\n      No docs";
	expect(frictionText(notes())).toBe(listed);

	for (const sim of [one, young]) dropRuns(home, sim.id);
	dropRuns(home, one.id);
	expect(frictionText(notes())).toBe(listed);
	expect([existsSync(join(runDirOf(home, one.id, "1-builder"), "agent.log")), existsSync(runDirOf(home, one.id, "2-reviewer")), existsSync(runsOf(home, young.id))]).toEqual([false, false, false]);
	expect(frictionText([])).toBe("No friction notes.");
});
