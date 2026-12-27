/**
 * Everything real: `flywheel watch` as its own process, a labelled issue on GitHub, and Claude Code as
 * builder and reviewer. The person asks for one change on the PR before merging. It costs about four agent runs, and starts `main` over in the repo it is given:
 * `bun test/intake/live.ts <owner/name>`. The person's part is played by this script.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exec } from "../../src/exec.ts";
import { githubApi } from "../../src/forge/api.ts";
import { github } from "../../src/forge/github.ts";
import { decide } from "../../src/kernel/decide.ts";
import { fold } from "../../src/kernel/story.ts";
import { journalOf } from "../../src/watch.ts";
import { git, write } from "../git/repos.ts";
import { SPEC } from "./fixture.ts";

const slug = process.argv[2];
if (!slug?.endsWith("-test")) throw new Error("give the test repo as owner/name; its name must end in -test, because main is written to");

const root = mkdtempSync(join(tmpdir(), "flywheel-live-"));
const [home, clone] = [join(root, "home"), join(root, "clone")];
mkdirSync(home);
console.log(root);
await git(root, "clone", "--quiet", `git@github.com:${slug}.git`, clone);
await git(clone, "config", "user.name", "Test");
await git(clone, "config", "user.email", "test@example.com");
for (const old of readdirSync(clone)) if (old !== ".git") rmSync(join(clone, old), { recursive: true });
const files = {
	"greet.ts": "const [name] = process.argv.slice(2);\nconsole.log(`Hello, ${name}!`);\n",
	"greet.test.ts": 'import { expect, test } from "bun:test";\n\ntest("greets", () => {\n\tconst { stdout } = Bun.spawnSync(["bun", "greet.ts", "Ada"], { cwd: import.meta.dir });\n\texpect(stdout.toString()).toBe("Hello, Ada!\\n");\n});\n',
	"AGENTS.md": "# Rules\n\n- Bun and TypeScript, indented with tabs. No dependencies.\n- Every behaviour of the CLI has a test that runs the CLI.\n",
	".github/workflows/ci.yml": "name: ci\non: pull_request\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: oven-sh/setup-bun@v2\n      - run: bun test\n",
	".agents/flywheel.yaml": 'roles: { builder: [sonnet], reviewer: [sonnet] }\nchecks: ["bun test"]\nlimits: { runMinutes: 15, stallMinutes: 5, retries: 1, continues: 0, reviewRounds: 2 }\n',
};
for (const [file, text] of Object.entries(files)) write(clone, file, text);
await git(clone, "add", "--all");
await git(clone, "commit", "--quiet", "--allow-empty", "--message", "start over for a live test");
await git(clone, "push", "--quiet", "origin", "HEAD:main");

const api = githubApi(exec);
const forge = github(api);
await api("GET", `repos/${slug}/labels/flywheel`).catch(() => api("POST", `repos/${slug}/labels`, { name: "flywheel", color: "1d76db" }));
const issue = await api<{ number: number; html_url: string }>("POST", `repos/${slug}/issues`, { title: "Shout a greeting", body: "Please keep the usual greeting as it is.", labels: ["flywheel"] });
console.log(issue.html_url);
const name = `${issue.number}-shout`;
await git(clone, "checkout", "--quiet", "-b", `spec/${name}`);
write(
	clone,
	`.agents/specs/${name}/spec.md`,
	SPEC.replace("# Login", "# Shout a greeting")
		.replace("Nobody can log in.", "A greeting cannot stand out.")
		.replace("A form.", "A `--shout` flag.")
		.replace("1. As a user I can log in.", "1. As a user I can run `bun greet.ts Ada --shout` and see `HELLO, ADA!`.\n2. As a user who forgets the name, I see `Usage: bun greet.ts <name> [--shout]` on stderr and exit code 2.")
		.replace("## Implementation Decisions\n\nNone.", "## Implementation Decisions\n\n`--shout` may come before or after the name."),
);
await git(clone, "add", "--all");
await git(clone, "commit", "--quiet", "--message", "spec");
await git(clone, "push", "--quiet", "origin", `spec/${name}`);
await git(clone, "checkout", "--quiet", "--detach");

writeFileSync(join(home, "config.yaml"), `pollSeconds: 5\nnotify: 'echo "$FLYWHEEL_WHAT | $FLYWHEEL_TITLE | $FLYWHEEL_TEXT | $FLYWHEEL_URL" >> ${join(home, "told")}'\nexecutors:\n  sonnet: { harness: claude, model: sonnet, thinking: medium }\nrepos:\n  - { slug: ${slug}, path: ${clone} }\n`);
const cli = [process.execPath, resolve(import.meta.dir, "../../src/cli.ts")] as const;
const env = { ...process.env, FLYWHEEL_HOME: home };
const flywheel = async (...args: string[]): Promise<void> => {
	const { stdout, stderr } = await exec({ argv: [...cli, ...args], env });
	console.log(`$ flywheel ${args.join(" ")}\n${stdout}${stderr}`);
};
await flywheel("doctor");

const watch = Bun.spawn([...cli, "watch"], { env, stdout: "inherit", stderr: "inherit" });
try {
	const id = `${slug}#${issue.number}`;
	const giveUp = Date.now() + 35 * 60_000;
	let merged = false;
	let asked = false;
	let shown = 0;
	while (true) {
		await Bun.sleep(3000);
		const facts = journalOf(home).read(id);
		if (facts.length === 0) continue;
		const story = fold(facts);
		const next = decide(story, Date.now());
		if (story.runs.length > shown) {
			shown = story.runs.length;
			await flywheel("status");
		}
		if ("over" in next || story.stop || Date.now() > giveUp) break;
		const pr = story.prs.get("home");
		if (!merged && pr && "wait" in next && next.wait.for === "merge") {
			await flywheel("status");
			if (!asked) {
				asked = true;
				await api("POST", `repos/${slug}/issues/${pr.number}/comments`, { body: "Flywheel: also accept `-s` as a short form of `--shout`, and name it in the usage text." });
				console.log("asked for a change on the PR");
				continue;
			}
			if (story.wishes.length === 0) continue;
			merged = (await exec({ argv: ["gh", "pr", "merge", String(pr.number), "--repo", slug, "--merge"] })).code === 0;
		}
	}
	await flywheel("status");
	await flywheel("logs", String(issue.number));
	console.log("told:", existsSync(join(home, "told")) ? readFileSync(join(home, "told"), "utf8") : "nothing");
	console.log("wishes:", JSON.stringify(fold(journalOf(home).read(id)).wishes));
	console.log("issue:", JSON.stringify(await forge.issue(slug, issue.number)));
	console.log("refs:", (await git(clone, "ls-remote", "origin")).replaceAll("\t", " "));
} finally {
	watch.kill("SIGTERM");
	await watch.exited;
}
