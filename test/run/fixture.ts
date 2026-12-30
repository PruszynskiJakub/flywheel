import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, commitAll, realRepos, write } from "../git/repos.ts";
import { type Workspace, workspaces } from "../../src/git/workspace.ts";
import { decide, type Decision } from "../../src/kernel/decide.ts";
import type { Effect, Pr, RepoPlan } from "../../src/kernel/fact.ts";
import { isMerged, type Story } from "../../src/kernel/story.ts";
import { type Assignment, runDirOf, runs } from "../../src/run/runs.ts";
import { boxTrouble } from "../../src/run/sandbox.ts";
import { Sim } from "../sim.ts";

export const SPEC_DIR = ".agents/specs/1-login";
const w = workspaces(git);

export const PR_MD = "## Summary\n\n```text\nlogin\n```\n\n## Evidence\n\nran it\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** small\n";

/** Tests use the real sandbox where there is one. */
export const SANDBOX = boxTrouble() === null ? "commands" : "none";

/**
 * Lines every fake agent starts with. `run` is the run's id. `doctor` asks for the version, in whatever folder and
 * environment the tests have. When Flywheel works on itself, those are a real run's, and its commits must stay clean.
 */
const PRELUDE = `#!/bin/sh
[ "$1" = --version ] && echo fake && exit
case $FLYWHEEL_RUN_DIR in "$(dirname "$0")"/*) ;; *) echo "this is not a run of the fake agent's own" >&2; exit 1;; esac
ctx="$FLYWHEEL_RUN_DIR/run.json"
run=$(basename "$FLYWHEEL_RUN_DIR")
spec=${SPEC_DIR}
printf '%s\\n' "$@" > "$FLYWHEEL_RUN_DIR/args"
env > "$FLYWHEEL_RUN_DIR/env"
cat > "$FLYWHEEL_RUN_DIR/stdin"
fw() { "$FLYWHEEL_BIN" agent "$@"; }
commit() { git add -A && git commit -qm "$1"; }
prove() { echo "saw it" > "$FLYWHEEL_SCRATCH/proof.txt"; fw evidence --story 1 --verdict pass --proof "logged in" --file "$FLYWHEEL_SCRATCH/proof.txt"; }
review() { fw review; }
`;
export const BUILD = `echo "work of $run" >> app.txt; cat > $spec/pr.md <<'MD'\n${PR_MD}MD\nprove; commit work; fw finish --outcome ready --summary done --next none`;
export const APPROVE = `echo '{"statuses":[],"findings":[],"unverified":[]}' | review`;

/** The kernel, real git and real agent processes. Simulated: the model (a shell script), the forge and the person. */
export class RunSim extends Sim {
	readonly runs;
	constructor(
		plans: readonly RepoPlan[],
		readonly real: Awaited<ReturnType<typeof realRepos>>,
		readonly assignment: Assignment,
	) {
		super(plans);
		this.now = Date.now();
		this.runs = runs({ home: join(real.root, "flywheel"), assignment: () => assignment, w, now: () => this.now });
	}
	runDir(id: string): string {
		return runDirOf(join(this.real.root, "flywheel"), this.id, id);
	}
	read(run: string, file: string): string {
		return readFileSync(join(this.runDir(run), file), "utf8");
	}
	has(run: string, file: string): boolean {
		return existsSync(join(this.runDir(run), file));
	}
	override async observe(story: Story) {
		const seen = [...(await this.runs.observe(story)), ...(await super.observe(story))];
		for (const o of seen) if (o.type === "seen" && o.state.is === "merged" && !isMerged(story, o.repo)) await this.real.mergePr(o.repo);
		return seen;
	}
	override async perform(story: Story, effect: Effect): Promise<{ readonly pr?: Pr } | void | "not yet"> {
		if (effect.do === "run") return this.runs.start(story, effect);
		const ws: Workspace = this.runs.workspace(story);
		if (effect.do === "push") await w.push(ws, effect.repo, effect.sha);
		if (effect.do === "release") await w.release(ws);
		return super.perform(story, effect);
	}
	get next(): Decision {
		return decide(this.story, this.now);
	}
	/** Passes, a second apart on the story's clock, until the test is true. */
	async until(done: () => boolean): Promise<void> {
		const giveUp = Date.now() + 40_000;
		while (!done()) {
			if (Date.now() > giveUp) throw new Error(`still waiting; next: ${JSON.stringify(this.next)}; log: ${this.logs.join("; ")}`);
			await this.pass(1, 1 / 60);
			await Bun.sleep(60);
		}
	}
	over = (): boolean => "over" in this.next;
	stopped = (): boolean => this.story.stop !== null;
}

/** A story on real repos, with `script` as the agent. */
export async function runSim(plans: readonly RepoPlan[], script: string, over: Partial<Assignment> = {}, sandbox: "commands" | "none" = SANDBOX): Promise<RunSim> {
	const writable = plans.filter((p) => p.access === "changes").map((p) => p.name);
	const real = await realRepos(writable, plans.filter((p) => p.access === "reads").map((p) => p.name));
	await real.mateCommits("home", `${SPEC_DIR}/spec.md`, "# Login\n\n1. As a user I can log in.\n");
	const bin = join(real.root, "fake-claude");
	writeFileSync(bin, `${PRELUDE}\n${script}\n`);
	chmodSync(bin, 0o755);
	const executor = { harness: "claude", model: "fake", effort: "low", bin, sandbox } as const;
	return new RunSim(plans, real, {
		title: "Login",
		issue: null,
		dir: real.ws.dir,
		branch: real.ws.branch,
		home: "home",
		repos: plans.map(({ name }) => ({ name, slug: `acme/${name}`, gitlab: null, clone: real.at("clone", name), origin: null, base: "main", wall: name === "home" ? null : { slug: "acme/home", issue: 7 }, checks: name === "home" ? ["test -s app.txt"] : [] })),
		order: [],
		specDir: SPEC_DIR,
		spec: null,
		label: null,
		stories: [{ number: 1, text: "As a user I can log in." }],
		protected: [],
		rules: [],
		executors: { builder: executor, reviewer: executor },
		skills: [],
		runMinutes: 60,
		stallMinutes: 20,
		ports: { from: 3000, to: 3009 },
		...over,
	});
}
export { commitAll, git, write };
