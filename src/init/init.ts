/**
 * `flywheel init`: everything a repo needs to be served from this machine, but for the merge of its setup PR. It looks,
 * asks what only the dev knows, shows what it is about to do, and does it after one yes. Each change looks first, so
 * another run does only what is missing.
 */
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Exec } from "../exec.ts";
import { github } from "../forge/github.ts";
import { parseRepo, REPO_FILE, type RepoConfig, rolesOf } from "../intake/config.ts";
import type { Sha } from "../kernel/fact.ts";
import { secretsIn } from "../secrets.ts";
import { watching } from "../watch.ts";
import { labelsOf, look, lookAtMachine, type Look, SETUP_BRANCH, setupPull } from "./look.ts";
import { answersFor, type Asker, confirm, type Flags, Left, namesIn, unknownNames } from "./questions.ts";
import { addRepo, diffText, entryLine, newMachine, setupBody, setupText, SETUP_TITLE } from "./rules.ts";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function readFlags(argv: readonly string[]): { readonly path: string; readonly flags: Flags } {
	const on = { type: "boolean" } as const;
	const text = { type: "string", multiple: true } as const;
	const { values, positionals } = parseArgs({ args: [...argv], allowPositionals: true, options: { check: text, "no-checks": on, builder: text, reviewer: text, ci: on, "no-ci": on, public: on, yes: on } });
	if (positionals.length > 1) throw new Error(`Give one path at the most, not ${positionals.length}: ${positionals.join(", ")}`);
	if (values.check && values["no-checks"]) throw new Error("`--check` and `--no-checks` contradict each other: give one of them.");
	if (values.ci && values["no-ci"]) throw new Error("`--ci` and `--no-ci` contradict each other: give one of them.");
	if (values.check?.some((command) => command.trim() === "")) throw new Error('`--check` needs a command, such as `--check "npm test"`.');
	const names = (role: "builder" | "reviewer"): string[] | undefined => {
		const given = values[role];
		const found = namesIn(given?.join() ?? "");
		if (given && found.length === 0) throw new Error(`\`--${role}\` needs the name of an executor, or several with commas in between.`);
		return given && found;
	};
	const [builder, reviewer] = [names("builder"), names("reviewer")];
	const checks = values["no-checks"] ? [] : values.check?.map((command) => command.trim());
	const ci = values.ci ? true : values["no-ci"] ? false : undefined;
	return {
		path: positionals[0] ?? ".",
		flags: { ...(checks && { checks }), ...(builder && { builder }), ...(reviewer && { reviewer }), ...(ci !== undefined && { ci }), ...(values.public && { public: true }), ...(values.yes && { yes: true }) },
	};
}

/** One change that is missing. */
interface Step {
	/** For the preview. */
	readonly will: string;
	/** In a few words, for when it was not reached. */
	readonly short: string;
	/** Does it, and tells each thing that is done as soon as it is. */
	run(done: (text: string) => void): Promise<void>;
}

const indented = (text: string): string => text.trimEnd().split("\n").map((line) => (line === "" ? "" : `    ${line}`)).join("\n");

/** Puts the file in place in one step, as a watch may read it at any moment. */
function writeMachine(file: string, before: string | null, text: string): void {
	const changed = (): Error => new Error("the file has changed since the preview, so it was left alone");
	if (before === null) mkdirSync(dirname(file), { recursive: true });
	else if (!existsSync(file)) throw changed();
	const target = before === null ? file : realpathSync(file);
	const fresh = join(dirname(target), `.${basename(target)}.${process.pid}.new`);
	try {
		// Not for others to read, even for a moment, when the file itself is not.
		writeFileSync(fresh, text, { flag: "wx", mode: before === null ? 0o666 : 0o600 });
		if (before === null) {
			// Unlike a rename this fails when there is a file by now.
			try {
				linkSync(fresh, target);
			} catch (error) {
				throw (error as NodeJS.ErrnoException).code === "EEXIST" ? changed() : error;
			}
			return;
		}
		chmodSync(fresh, statSync(target).mode & 0o7777);
		if (readFileSync(target, "utf8") !== before) throw changed();
		renameSync(fresh, target);
	} finally {
		rmSync(fresh, { force: true });
	}
}

/** A commit on the default branch with only the setup file, made without the dev's checkout or index. */
async function commitSetup({ root, tip, machine: { git } }: Look, text: string): Promise<Sha> {
	const dir = mkdtempSync(join(tmpdir(), "flywheel-init-"));
	try {
		const file = join(dir, "flywheel.yaml");
		writeFileSync(file, text);
		const apart = git.withIndex(join(dir, "index"));
		const blob = await git(root, "hash-object", "-w", "--no-filters", "--", file);
		await apart(root, "read-tree", tip);
		await apart(root, "update-index", "--add", "--cacheinfo", `100644,${blob},${REPO_FILE}`);
		return await git(root, "commit-tree", await apart(root, "write-tree"), "-p", tip, "-m", SETUP_TITLE);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** What this repo asks for and this machine does not have. Whoever set it up may call their executors something else. */
function executorsAdvice({ machine: { config, file } }: Look, setup: RepoConfig): string | null {
	if ("ok" in rolesOf(setup, config)) return null;
	const { builder, reviewer } = setup.roles;
	const missing = [...builder, ...reviewer].find((name) => !Object.hasOwn(config.executors, name));
	return `This repo asks for executors that your machine does not have. Under \`executors:\` in ${file}, define at least one for each role (builder: ${builder.join(" or ")}; reviewer: ${reviewer.join(" or ")}), for example:\n\n  ${missing}: { harness: claude, model: opus, thinking: high }`;
}

/** Of a text that was read back already. */
function configOf(text: string): RepoConfig {
	const parsed = parseRepo(text);
	if ("problems" in parsed) throw new Error(parsed.problems.join("\n"));
	return parsed.ok;
}

interface Plan {
	readonly steps: readonly Step[];
	/** What is there already. */
	readonly present: readonly string[];
	/** The machine config cannot be edited, and this is the line that the dev has to add. */
	readonly byHand: string | null;
	/** What the dev has to do in the end, besides the merge. */
	readonly left: readonly string[];
	/** The setup PR, once there is one. */
	link(): string | null;
}

/** What is missing, in the order in which it will be done. `text` is the setup file, and `config` what it says. */
function planFor(found: Look, text: string, config: RepoConfig): Plan {
	const { root, slug, base, setup, pull, machine } = found;
	const { git, api, file, text: before } = machine;
	const forge = github(api);
	const steps: Step[] = [];
	const present: string[] = [];
	const left: string[] = [];
	let byHand: string | null = null;
	let link = pull?.url ?? null;

	if (found.labels.includes(config.label.toLowerCase())) present.push(`the label \`${config.label}\``);
	else
		steps.push({
			will: `Make the label \`${config.label}\` on GitHub.`,
			short: `the label \`${config.label}\``,
			async run(done) {
				if (!(await labelsOf(api, slug)).includes(config.label.toLowerCase())) await api("POST", `repos/${slug}/labels`, { name: config.label, description: "Flywheel works on this", color: "0e8a16" });
				done(`the label \`${config.label}\``);
			},
		});

	if (setup?.from === "default") present.push(`the setup, on \`${base}\``);
	else if (pull) present.push(`the setup PR, ${pull.url}`);
	else {
		const body = setupBody(config);
		const secrets = secretsIn(`${text}\n${body}`);
		if (secrets.length > 0) throw new Error(`The setup file would hold ${secrets.join(" and ")}, and everybody who sees the repo would see it. Nothing was changed.`);
		const from = setup ? `, as it is in your checkout (${join(root, REPO_FILE)})` : "";
		steps.push({
			will: `Open the PR "${SETUP_TITLE}" from the branch \`${SETUP_BRANCH}\` to \`${base}\`${found.leftBranch ? ", in place of what that branch has now" : ""}. It adds one file, ${REPO_FILE}${from}:\n\n${indented(text)}\n`,
			short: `the PR "${SETUP_TITLE}"`,
			async run(done) {
				const there = await setupPull(forge, slug);
				if (!there) {
					const ref = `refs/heads/${SETUP_BRANCH}`;
					const commit = await commitSetup(found, text);
					await git.remote(root, "push", "--quiet", `--force-with-lease=${ref}:${found.leftBranch ?? ""}`, "origin", `${commit}:${ref}`).catch((error: Error) => {
						throw /stale info/.test(error.message) ? new Error(`somebody pushed to the branch \`${SETUP_BRANCH}\` in the meantime, so it was left as it is`) : error;
					});
					done(`the branch \`${SETUP_BRANCH}\` on GitHub`);
				}
				link = (there ?? (await forge.open({ slug, gitlab: null, wall: null }, { branch: SETUP_BRANCH, base, title: SETUP_TITLE, body }))).url;
				done(`the setup PR, ${link}`);
			},
		});
	}

	const entry = { slug, path: root };
	if (found.listed) present.push(`the repo in ${file}`);
	else {
		const after = before === null ? newMachine(entry) : addRepo(before, entry);
		if (after === null) {
			byHand = `Add the repo to \`repos:\` in ${file}:\n\n  ${entryLine(entry)}`;
			left.push(byHand);
		} else
			steps.push({
				will: before === null ? `Write ${file}, the config of this machine:\n\n${indented(after)}\n` : `Add the repo to ${file}:\n\n${indented(diffText(before, after))}\n`,
				short: `the repo in ${file}`,
				async run(done) {
					writeMachine(file, before, after);
					done(`the repo in ${file}`);
				},
			});
	}
	if (!found.pointed) {
		const head = "refs/remotes/origin/HEAD";
		steps.push({
			will: `Point \`origin/HEAD\` of your clone to \`${base}\`, the default branch: Flywheel reads the setup through it.`,
			short: "`origin/HEAD` of your clone",
			async run(done) {
				await git(root, "symbolic-ref", head, `refs/remotes/origin/${base}`);
				done(`\`origin/HEAD\` of your clone points to \`${base}\``);
			},
		});
	}
	const advice = executorsAdvice(found, config);
	if (advice) left.push(advice);
	return { steps, present, byHand, left, link: () => link };
}

function preview({ machine: { file } }: Look, { steps, present, byHand }: Plan): string {
	return [
		...(present.length > 0 ? [`\nIn place already:\n${present.map((text) => `  - ${text}`).join("\n")}`] : []),
		...(byHand ? [`\n${file} is left alone, as it has a shape that cannot be edited safely. You will get the line to add by hand.`] : []),
		steps.length > 0 ? `\nThis is what will be done:\n\n${steps.map(({ will }, i) => `${i + 1}. ${will}`).join("\n")}` : `\n${byHand ? "The rest" : "Everything"} is in place, so nothing is changed.`,
	].join("\n");
}

export interface InitDeps {
	/** Flywheel's own folder. */
	readonly home: string;
	/** Where in the clone it was called, or the path it was given. */
	readonly cwd: string;
	readonly exec: Exec;
	readonly flags: Flags;
	/** Null without a terminal: then nothing is asked. */
	readonly terminal: (() => Asker & { close(): void }) | null;
	readonly say: (text: string) => void;
}

/** Returns the exit code: 0 when at most the merge of the setup PR is missing. Throws when it stops before any change. */
export async function init({ home, cwd, exec, flags, terminal, say }: InitDeps): Promise<number> {
	const machine = lookAtMachine(home, exec);
	const unknown = unknownNames([...(flags.builder ?? []), ...(flags.reviewer ?? [])], machine.executors);
	if (unknown) throw new Error(unknown);
	const found = await look(machine, exec, resolve(cwd));
	const { root, slug, base, setup } = found;
	say(`${slug}, in ${root}`);

	const asker = terminal?.() ?? null;
	try {
		if (setup) {
			const where = { default: `on \`${base}\``, pull: "in its setup PR", checkout: "in the checkout" }[setup.from];
			const idle = [...(flags.checks ? ["--check, --no-checks"] : []), ...(flags.builder ? ["--builder"] : []), ...(flags.reviewer ? ["--reviewer"] : []), ...(flags.ci !== undefined ? ["--ci, --no-ci"] : []), ...(flags.public ? ["--public"] : [])];
			if (idle.length > 0) say(`\nThe repo has a setup already, ${where}, so these flags have no effect: ${idle.join(", ")}.`);
		}
		const text = setup?.text ?? setupText(await answersFor({ ...found, executors: machine.executors }, flags, asker, say));
		const plan = planFor(found, text, setup?.config ?? configOf(text));
		say(preview(found, plan));
		if (plan.steps.length > 0 && !flags.yes) {
			if (!asker) throw new Error("\nNothing was changed. To do all this, run the same command with `--yes`.");
			await confirm(asker);
		}
		asker?.close();
		return await carryOut(found, plan, home, say);
	} catch (error) {
		if (!(error instanceof Left)) throw error;
		say(error.message);
		return 1;
	} finally {
		asker?.close();
	}
}

async function carryOut({ slug, setup }: Look, { steps, left, link }: Plan, home: string, say: (text: string) => void): Promise<number> {
	const done: string[] = [];
	if (steps.length > 0) say("");
	for (const [i, { run, short }] of steps.entries()) {
		try {
			await run((text) => {
				done.push(text);
				say(`Done: ${text}`);
			});
		} catch (error) {
			const missing = steps.slice(i).map((step) => step.short);
			say(
				[
					`\nIt stopped at ${short}: ${messageOf(error)}`,
					`\nDone: ${done.length > 0 ? done.join("; ") : "nothing"}.`,
					`Not done: ${missing.join("; ")}.`,
					"Nothing is undone. Run `flywheel init` again: it does only what is missing.",
				].join("\n"),
			);
			return 1;
		}
	}
	left.forEach((text) => say(`\n${text}`));
	const url = setup?.from === "default" ? null : link();
	if (url) say(`\nThe last step: merge ${url}\nFlywheel starts to work in ${slug} once that is merged, and not before.`);
	else if (left.length === 0) say(`\n${slug} is set up on this machine. \`flywheel doctor\` checks it.`);
	if (!watching(home)) say("No watch is running: start it with `flywheel watch`.");
	return left.length > 0 ? 1 : 0;
}
