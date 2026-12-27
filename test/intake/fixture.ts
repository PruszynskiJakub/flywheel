import { writeFileSync } from "node:fs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { exec } from "../../src/exec.ts";
import { inbox } from "../../src/intake/intake.ts";
import { decide, type Decision } from "../../src/kernel/decide.ts";
import { fold, type Story } from "../../src/kernel/story.ts";
import { preparations, type Preparations } from "../../src/run/preparations.ts";
import { journalOf, passes } from "../../src/watch.ts";
import { FakeGitHub } from "../forge/fake-github.ts";
import { FakeGitLab } from "../forge/fake-gitlab.ts";
import { commitAll, git, runSim, SANDBOX, SPEC_DIR, write } from "../run/fixture.ts";
import { HUB, ONE_REPO } from "../sim.ts";

export const SPEC = `# Login

## Problem Statement

Nobody can log in.

## Solution

A form.

## User Stories

1. As a user I can log in.

## Implementation Decisions

None.

## Testing Decisions

The seam is the CLI.

## Out of Scope

None.

## Further Notes

None.

## Open unknowns

None.
`;

/** Cloned by Flywheel itself, so none of them uses the fixture's own clones. */
const members = (root: string, host: string | null): string =>
	["api", "app", "guide"].map((name, i) => `${i === 0 ? "members:\n" : ""}  - { name: ${name}, repo: ${host && name === "app" ? `acme/mobile/app, gitlab: ${host}` : `acme/${name}`}, remote: "${root}/origin/${name}", ${name === "guide" ? "reference: true" : 'checks: ["test -s app.txt"]'} }\n`).join("");

/** The whole watch over real config files and repos. Not real: the model and the forges' servers. `host`: the GitLab that has the hub's app. */
export async function watched(script: string, hub = false, host: string | null = null) {
	const { real, assignment } = await runSim(hub ? HUB : ONE_REPO, script);
	const home = join(real.root, "home");
	const clone = real.at("clone", "home");
	const mate = real.at("mate", "home");
	const origin = real.at("origin", "home");
	mkdirSync(home);
	writeFileSync(
		join(home, "config.yaml"),
		`sandbox: ${SANDBOX}\nexecutors:\n  strong: { harness: claude, model: big }\n  fast: { harness: claude, model: small }\nrepos:\n  - { slug: acme/home, path: ${clone} }\nbins: { claude: ${assignment.executors.builder.bin} }\n`,
	);
	await real.mateCommits("home", ".agents/flywheel.yaml", 'roles: { builder: [strong], reviewer: [strong, fast] }\nchecks: ["test -s app.txt"]\n' + (hub ? members(real.root, host) : ""));

	const github = new FakeGitHub((slug) => real.at("origin", slug.split("/")[1] as string));
	const gitlab = new FakeGitLab((slug) => real.at("origin", slug.split("/").at(-1) as string));
	const logs: string[] = [];
	let ahead = 0;
	const now = (): number => Date.now() + ahead;
	const both: typeof exec = (request) => (request.argv[0] === "gh" ? github.exec(request) : request.argv[0] === "glab" ? gitlab.exec(request) : exec(request));
	let preparing: Preparations;
	const restart = (): ReturnType<typeof passes> => passes({ home, exec: (request) => self.exec(request), preparing: (preparing = preparations()), now, free: () => self.free, log: (line) => logs.push(line) });
	let pass: ReturnType<typeof restart>;
	const journal = journalOf(home);

	const land = async (name: string, branch: string): Promise<void> => {
		const mate = real.at("mate", name);
		await git(mate, "fetch", "--quiet", "origin");
		await git(mate, "checkout", "--quiet", "-B", "main", "origin/main");
		await git(mate, "merge", "--quiet", "--no-edit", `origin/${branch}`);
		await git(mate, "push", "--quiet", "origin", "main");
	};

	const self = {
		real,
		home,
		github,
		gitlab,
		logs,
		exec: both,
		/** Free disk, in percent. */
		free: 50,
		journal,
		/** Passes; what is prepared beside one is ready before the next. */
		pass: async (times = 1) => {
			for (let i = 0; i < times; i++) {
				await pass();
				await preparing.settled();
			}
		},
		/** One pass, which leaves behind what it began. */
		quickPass: async () => void (await pass()),
		restart: () => void (pass = restart()),
		later: (minutes: number) => void (ahead += minutes * 60_000),
		now,
		ask: (issue = 1) => inbox(home).ask("acme/home", issue),
		label: (issue = 1) => github.issues.set(issue, { title: "Log in", state: "open", labels: ["flywheel", "bug"] }),
		story: (id = "acme/home#1"): Story => fold(journal.read(id)),
		next: (id?: string): Decision => decide(self.story(id), now()),
		waitsFor: (what: string, id?: string) => (): boolean => {
			if (!journal.stories().includes(id ?? "acme/home#1")) return false;
			const next = self.next(id);
			return "wait" in next && next.wait.for === what;
		},
		async until(done: () => boolean): Promise<void> {
			const giveUp = Date.now() + 40_000;
			while (!done()) {
				if (Date.now() > giveUp) throw new Error(`still waiting; ${logs.join("\n")}`);
				await self.pass();
				await Bun.sleep(60);
			}
		},
		/** The author pushes a spec branch, cut from main. Null takes it away. */
		async spec(text: string | null, branch = "spec/1-login"): Promise<void> {
			await git(mate, "fetch", "--quiet", "origin");
			if (text === null) return void (await git(mate, "push", "--quiet", "origin", `:refs/heads/${branch}`));
			await git(mate, "checkout", "--quiet", "-B", branch, "origin/main");
			write(mate, `${SPEC_DIR}/spec.md`, text);
			await commitAll(mate, "spec");
			await git(mate, "push", "--quiet", "--force", "origin", branch);
		},
		/** The watch has not looked for a while at a story that only waits for a merge, so the next pass does. */
		rested: () => self.later(5),
		async merge(index = 0): Promise<void> {
			self.rested();
			const pull = github.pulls[index] as FakeGitHub["pulls"][number];
			const name = pull.repo.split("/")[1] as string;
			await land(name, pull.branch);
			Object.assign(pull, { state: "closed", merged: true });
			if (name === "home") Object.assign(github.issues.get(1) as object, { state: "closed" });
		},
		async mergeOnGitLab(): Promise<void> {
			const [merge] = gitlab.merges;
			if (!merge) throw new Error("there is no MR");
			self.rested();
			await land(merge.repo.split("/").at(-1) as string, merge.branch);
			merge.state = "merged";
		},
		refs: async (): Promise<string[]> => (await git(origin, "for-each-ref", "--format=%(refname)")).split("\n"),
		comments: (kind: string): string[] => github.comments.map((c) => c.body).filter((body) => body.includes(`<!-- flywheel:${kind}`)),
	};
	pass = restart();
	return self;
}
