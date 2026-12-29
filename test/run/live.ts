/**
 * One small story with a real builder and reviewer, on repos in a temp folder. It costs two agent runs, so it is
 * started by hand: `bun test/run/live.ts [model] [reviewer's model]`. The forge is simulated.
 * A model with a provider, such as `openai-codex/gpt-6.1-sol`, runs in pi, any other in Claude Code.
 */
import type { Effect } from "../../src/kernel/fact.ts";
import type { Story } from "../../src/kernel/story.ts";
import type { Executor } from "../../src/run/claude.ts";
import { ONE_REPO } from "../sim.ts";
import { RunSim, runSim, SPEC_DIR } from "./fixture.ts";

const MAX_RUNS = 3;
const SPEC = `# Shout a greeting

## User stories

1. As a user I can run \`bun greet.ts Ada --shout\` and see \`HELLO, ADA!\`, so that the greeting stands out.
2. As a user who forgets the name, I see \`Usage: bun greet.ts <name> [--shout]\` on stderr and exit code 2.

## Implementation Decisions

- \`--shout\` may come before or after the name. Without it nothing changes.

## Testing Decisions

- \`greet.test.ts\` runs the CLI and covers both stories.
`;

const [model = "sonnet", reviewers = model] = process.argv.slice(2);
const executor = (name: string): Executor => ({ harness: name.includes("/") ? "pi" : "claude", model: name, effort: "medium" });
const base = await runSim(ONE_REPO, "exit 1");
const { real } = base;
const files = {
	"greet.ts": "const [name] = process.argv.slice(2);\nconsole.log(`Hello, ${name}!`);\n",
	"greet.test.ts": 'import { expect, test } from "bun:test";\n\ntest("greets", () => {\n\tconst { stdout } = Bun.spawnSync(["bun", "greet.ts", "Ada"], { cwd: import.meta.dir });\n\texpect(stdout.toString()).toBe("Hello, Ada!\\n");\n});\n',
	"AGENTS.md": "# Rules\n\n- Bun and TypeScript, indented with tabs. No dependencies.\n- Every behaviour of the CLI has a test that runs the CLI.\n",
	[`${SPEC_DIR}/spec.md`]: SPEC,
};
for (const [file, text] of Object.entries(files)) await real.mateCommits("home", file, text);

class Live extends RunSim {
	override async perform(story: Story, effect: Effect) {
		if (effect.do === "run" && story.runs.length > MAX_RUNS) throw new Error(`the live test stops at ${MAX_RUNS} runs`);
		console.log(`${new Date().toISOString().slice(11, 19)} ${effect.key}`);
		return super.perform(story, effect);
	}
}
const sim = new Live(ONE_REPO, real, {
	...base.assignment,
	title: "Shout a greeting",
	repos: base.assignment.repos.map((repo) => ({ ...repo, checks: ["bun test"] })),
	stories: [
		{ number: 1, text: "As a user I can shout a greeting." },
		{ number: 2, text: "As a user who forgets the name, I see the usage." },
	],
	executors: { builder: executor(model), reviewer: executor(reviewers) },
	runMinutes: 15,
	stallMinutes: 5,
});
console.log(real.root);
while (!sim.over() && !sim.stopped()) {
	sim.now = Date.now();
	await sim.pass(1, 0);
	await Bun.sleep(1000);
}
for (const run of sim.story.runs) console.log(run.id, JSON.stringify(run.end));
console.log("next:", JSON.stringify(sim.next), "stop:", JSON.stringify(sim.story.stop), "\nlogs:", sim.logs.join("\n"));
