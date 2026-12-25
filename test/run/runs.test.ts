import { afterAll, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { HUB, ONE_REPO } from "../sim.ts";
import { APPROVE, BUILD, git, type RunSim, runSim, SPEC_DIR } from "./fixture.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});
const start = async (...args: Parameters<typeof runSim>): Promise<RunSim> => {
	const sim = await runSim(...args);
	roots.push(sim.real.root);
	return sim;
};
const alive = (pid: string): boolean => {
	try {
		process.kill(Number(pid), 0);
		return true;
	} catch {
		return false;
	}
};

test.concurrent("a story through refusals, a finding, a fix and a merge", async () => {
	const sim = await start(
		ONE_REPO,
		`case $run in
1-builder) : > app.txt; fw finish --outcome ready --summary s --next n > "$FLYWHEEL_RUN_DIR/refusal"; echo "exit $?" >> "$FLYWHEEL_RUN_DIR/refusal"; ${BUILD};;
2-reviewer) echo '{"statuses":[],"findings":[{"axis":"spec","severity":"blocking","file":"home/app.txt","line":1,"evidence":"e","consequence":"c","fix":"f"}],"unverified":[]}' | review;;
3-builder) ${BUILD};;
4-reviewer) ${APPROVE} > "$FLYWHEEL_RUN_DIR/refusal"; fw finish --outcome continue --summary s --next n >> "$FLYWHEEL_RUN_DIR/refusal"; echo '{"statuses":[{"id":"R1","status":"fixed"}],"findings":[],"unverified":["Safari"]}' | review;;
esac`,
	);
	await sim.until(sim.over);
	expect(sim.logs).toEqual([]);
	expect(sim.next).toEqual({ over: "merged" });
	expect(sim.story.runs.map((r) => r.id)).toEqual(["1-builder", "2-reviewer", "3-builder", "4-reviewer"]);

	const refusal = sim.read("1-builder", "refusal");
	for (const part of ["home/app.txt", "A check fails in home/", "no evidence: #1", "pr.md is missing", "exit 2"]) expect(refusal).toContain(part);
	expect(sim.read("4-reviewer", "refusal")).toContain("missing: R1");
	expect(sim.read("4-reviewer", "refusal")).toContain("finish is for the builder");

	const review = await sim.real.show("home", "main", `${SPEC_DIR}/review.md`);
	expect(review).toContain("— Request changes");
	expect(review).toContain("- **R1 · blocking** — `home/app.txt:1`: e → c → f");
	expect(review).toContain("- R1 fixed");
	expect(review).toContain("— Approve");
	expect(await sim.real.show("home", "main", `${SPEC_DIR}/handoffs.md`)).toContain("| 1. As a user I can log in. | pass | logged in |");

	expect(sim.read("3-builder", "stdin")).toContain("R1 (blocking, `home/app.txt:1`)");
	expect(sim.read("4-reviewer", "stdin")).toContain("changed since the last round");
	expect(sim.read("4-reviewer", "proof.json")).toContain("logged in");
}, 60_000);

test.concurrent("a hub: work in a member, with its own PR text", async () => {
	const sim = await start(
		HUB,
		`case $run in
*builder) echo more >> ../api/app.txt; git -C ../api commit -qam api; echo more >> ../app/app.txt; ${BUILD} > "$FLYWHEEL_RUN_DIR/refusal"
	for repo in api app; do echo "# Log in" > $spec/pr-$repo.md; done; commit prs; git -C ../app commit -qam app; fw finish --outcome ready --summary done --next none;;
*) ${APPROVE};;
esac`,
	);
	await sim.until(sim.over);
	expect(sim.read("1-builder", "refusal")).toContain("home/.agents/specs/1-login/pr-api.md is missing");
	expect(sim.next).toEqual({ over: "merged" });
	expect(await sim.real.show("api", "main", "app.txt")).toBe("one\nmore");
	expect(sim.read("1-builder", "stdin")).toContain("`guide/`: read only");
	// Everything has merged, so nothing may be written any more.
	expect(sim.runs.workspace(sim.story).sites.filter((site) => site.writable)).toEqual([]);
}, 60_000);

test.concurrent("the agent gets no tokens, no session of ours and no personal MCP servers", async () => {
	process.env.GH_TOKEN = "secret";
	process.env.CLAUDECODE = "1";
	const sim = await start(ONE_REPO, `case $run in *builder) ${BUILD};; *) ${APPROVE};; esac`);
	await sim.until(() => sim.has("1-builder", "stdin"));
	const env = sim.read("1-builder", "env");
	expect(env).not.toMatch(/^(GH_TOKEN|CLAUDECODE)=/m);
	expect(env).toContain("FLYWHEEL_PORT_BASE=3000");
	expect(sim.read("1-builder", "args")).toContain("--strict-mcp-config");
	await sim.until(sim.over);
}, 60_000);

test.concurrent("starting a run twice, even at once, gives one agent", async () => {
	const sim = await start(ONE_REPO, 'echo x >> "$FLYWHEEL_RUN_DIR/count"; sleep 30');
	await sim.until(() => sim.has("1-builder", "count"));
	const effect = { key: "run:1-builder", do: "run", run: "1-builder", role: "builder", cause: { why: "first" }, retry: false, resumes: null } as const;
	const pid = sim.read("1-builder", "started/process");
	const context = sim.read("1-builder", "run.json");
	await sim.runs.start(sim.story, effect);
	// What a start that lost the race does.
	expect(Bun.spawnSync(["sh", `${sim.runDir("1-builder")}/launch.sh`]).exitCode).toBe(0);
	expect(sim.read("1-builder", "count")).toBe("x\n");
	expect(sim.read("1-builder", "started/process")).toBe(pid);
	expect(sim.read("1-builder", "run.json")).toBe(context);
	sim.now += 61 * 60_000;
	await sim.runs.observe(sim.story);
}, 60_000);

test.concurrent("a run that is late or silent is ended, with everything it started", async () => {
	for (const [minutes, why] of [
		[61, "it ran out of time"],
		[25, "no tool started or finished for 20 minutes"],
	] as const) {
		const sim = await start(ONE_REPO, 'sleep 300 & echo $! > "$FLYWHEEL_RUN_DIR/child"; echo $$ > "$FLYWHEEL_RUN_DIR/me"; sleep 300');
		await sim.until(() => sim.has("1-builder", "me"));
		expect(await sim.runs.observe(sim.story)).toEqual([]);
		sim.now += minutes * 60_000;
		expect(await sim.runs.observe(sim.story)).toEqual([{ type: "ended", run: "1-builder", end: { how: "lost", why } }]);
		await Bun.sleep(100);
		expect([alive(sim.read("1-builder", "child").trim()), alive(sim.read("1-builder", "me").trim())]).toEqual([false, false]);
	}
}, 60_000);

test.concurrent("an agent that dies is lost, with its last words", async () => {
	const sim = await start(ONE_REPO, `echo '{"type":"result","is_error":true,"result":"Please run /login"}'; exit 1`);
	await sim.until(sim.stopped);
	expect(sim.story.stop?.reason).toBe("the builder was lost: it stopped without finishing: Please run /login; no retries left (2/2 used)");
	expect(sim.read("2-builder", "stdin")).toContain("The run before this one was lost");
}, 60_000);

test.concurrent("a finished agent that lingers is ended, and what it said counts", async () => {
	const sim = await start(ONE_REPO, `case $run in *builder) ${BUILD}; sleep 300 & echo $! > "$FLYWHEEL_RUN_DIR/server"; sleep 300;; *) ${APPROVE};; esac`);
	await sim.until(sim.over);
	expect(alive(sim.read("1-builder", "server").trim())).toBe(false);
}, 60_000);

test.concurrent("an agent that finished gets time for its last words", async () => {
	const sim = await start(ONE_REPO, `case $run in *builder) ${BUILD}; sleep 1; echo '{"type":"result"}';; *) ${APPROVE};; esac`);
	await sim.until(sim.over);
	expect(sim.read("1-builder", "agent.log")).toEndWith('{"type":"result"}\n');
}, 60_000);

test.concurrent("an answer resumes the same session and says only the answer", async () => {
	const sim = await start(ONE_REPO, `case $run in 1-builder) fw ask --question "Which colour?";; 2-builder) ${BUILD};; *) ${APPROVE};; esac`);
	await sim.until(() => "wait" in sim.next && sim.next.wait.for === "answer");
	sim.reply = "Blue";
	await sim.until(sim.over);
	const session = JSON.parse(sim.read("1-builder", "run.json")).sessionId as string;
	expect(sim.read("1-builder", "args")).toContain(`--session-id\n${session}`);
	expect(sim.read("2-builder", "args")).toContain(`--resume\n${session}`);
	expect(sim.read("2-builder", "stdin")).toStartWith("The dev answered your question.\n\nQ: Which colour?\n\nA: Blue");
}, 60_000);

test.concurrent("work on another branch cannot be handed over", async () => {
	const sim = await start(ONE_REPO, `git checkout -qb mine; echo x >> app.txt; commit x; fw finish --outcome continue --summary s --next n > "$FLYWHEEL_RUN_DIR/refusal"; echo done > "$FLYWHEEL_RUN_DIR/ok"`);
	await sim.until(() => sim.has("1-builder", "ok"));
	expect(sim.read("1-builder", "refusal")).toContain("home is on mine, not on flywheel/1-login");
	expect(await git(`${sim.real.ws.dir}/home`, "log", "--format=%s", "-1")).toBe("x");
}, 60_000);
