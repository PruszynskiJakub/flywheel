/** From an issue to an open story: a label or a command, a spec that passes, and the issue's lock. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { github, Issue } from "../forge/github.ts";
import type { Slug } from "../forge/pulls.ts";
import { publicText, rejectedText } from "../forge/text.ts";
import type { Git } from "../git/git.ts";
import { decide } from "../kernel/decide.ts";
import type { Fact, Millis, RepoPlan, StoryId, Work } from "../kernel/fact.ts";
import { fold, type Story } from "../kernel/story.ts";
import { type Journal, outage, readAll, taking, Unreachable } from "../kernel/tick.ts";
import { readJson, writeJson } from "../run/context.ts";
import { HOME, type Home, loadRepo, type MachineConfig, type RepoConfig } from "./config.ts";
import type { issueLocks } from "./lock.ts";
import type { Checked } from "./shape.ts";
import { checkSpec, plansOf, SPEC_BRANCH, SPECS } from "./spec.ts";

/** `owner/name#42`, and `owner/name#42~2` when the issue is worked on again after its first story is over. */
const idOf = (repo: Slug, issue: number, time: number): StoryId => `${repo}#${issue}${time === 1 ? "" : `~${time}`}`;
export const issueOfStory = (id: StoryId): string => id.replace(/~\d+$/, "");
export const repoOfStory = (id: StoryId): Slug => id.slice(0, id.indexOf("#"));

export const isOver = (story: Story, now: Millis): boolean => "over" in decide(story, now);

/** The issue's latest story, and how many it has had. */
export function latest(journal: Journal, repo: Slug, issue: number): { readonly story: Story | null; readonly times: number } {
	const known = new Set(journal.stories());
	let times = 0;
	while (known.has(idOf(repo, issue, times + 1))) times++;
	return { times, story: times === 0 ? null : fold(journal.read(idOf(repo, issue, times))) };
}

/** `go`: start, or go on after a stop. */
type Want = "go" | "stop";

/** Requests from the command line. The watch is the only one that writes journals, so a command leaves a file. */
export function inbox(home: string) {
	const dir = join(home, "inbox");
	const file = (repo: Slug, issue: number): string => join(dir, `${encodeURIComponent(`${repo}#${issue}`)}.json`);
	/** A file from before there was anything else to ask for says nothing. */
	const wantOf = (repo: Slug, issue: number): Want | null => {
		const found = readJson<{ want?: Want }>(file(repo, issue));
		return found ? (found.want ?? "go") : null;
	};
	return {
		/** One file per issue: the last request is the one that counts. */
		ask(repo: Slug, issue: number, want: Want = "go"): void {
			mkdirSync(dir, { recursive: true });
			writeJson(file(repo, issue), { repo, issue, want });
		},
		asked: (want: Want): { readonly repo: Slug; readonly issue: number }[] =>
			(existsSync(dir) ? readdirSync(dir) : [])
				.map((name) => /^(.+)#(\d+)$/.exec(decodeURIComponent(name.replace(/\.json$/, ""))))
				.flatMap((match) => (match ? [{ repo: match[1] as string, issue: Number(match[2]) }] : []))
				.filter(({ repo, issue }) => wantOf(repo, issue) === want)
				.sort((a, b) => a.issue - b.issue),
		/** Unless the dev has asked for something else meanwhile. */
		clear(repo: Slug, issue: number, want: Want = "go"): void {
			if (wantOf(repo, issue) === want) rmSync(file(repo, issue), { force: true });
		},
	};
}

export interface IntakeDeps {
	readonly machine: MachineConfig;
	readonly git: Git;
	readonly forge: ReturnType<typeof github>;
	readonly locks: ReturnType<typeof issueLocks>;
	readonly journal: Journal;
	readonly inbox: ReturnType<typeof inbox>;
	readonly now: () => Millis;
	readonly log: (line: string) => void;
	/** Refusals already on their issue. Only saves asking GitHub again. */
	readonly told: Set<string>;
	/** The configs as they were when they could last be read. */
	readonly lastGood: Map<Slug, RepoConfig>;
	/** Homes whose issues cannot be asked for, and since when. */
	readonly away: Map<Slug, { readonly since: Millis; readonly why: string }>;
	/** Why no new story may start, such as a full disk. */
	readonly full: string | null;
	/** Does something with a clone, unless a run is being prepared in it. Returns whether it was done. */
	readonly unlessBusy: (clone: string, work: () => Promise<unknown>) => Promise<boolean>;
}

type Spec = { readonly spec: Work["spec"]; readonly repos: readonly RepoPlan[] };
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const usesText = (repos: readonly RepoPlan[]): string => repos.filter(({ name }) => name !== HOME).map(({ name, access }) => `${name} ${access}`).sort().join(", ") || "none";

/** The issue's spec, from its own branch. `sha` is null when there is no one branch to read. */
async function specOf(git: Git, clone: string, issue: number, config: RepoConfig): Promise<{ readonly sha: string | null; readonly spec: Checked<Spec> }> {
	const refs = (await git(clone, "for-each-ref", "--format=%(refname:lstrip=3)", `refs/remotes/origin/${SPEC_BRANCH}${issue}-*`)).split("\n").filter(Boolean);
	const [branch] = refs;
	const none = (problem: string) => ({ sha: null, spec: { problems: [problem] } });
	if (!branch) return none(`There is no spec: push it on a branch \`${SPEC_BRANCH}${issue}-<slug>\`, as \`${SPECS}/${issue}-<slug>/spec.md\`.`);
	if (refs.length > 1) return none(`There is more than one spec branch (${refs.map((ref) => `\`${ref}\``).join(", ")}): keep one.`);
	const sha = await git(clone, "rev-parse", `refs/remotes/origin/${branch}`);
	const dir = `${SPECS}/${branch.slice(SPEC_BRANCH.length)}`;
	const file = `${dir}/spec.md`;
	if (!(await git(clone, "ls-tree", "--name-only", sha, file))) return { sha, spec: { problems: [`The branch \`${branch}\` has no \`${file}\`.`] } };
	const checked = checkSpec(await git(clone, "show", `${sha}:${file}`), config.members);
	if ("problems" in checked) return { sha, spec: checked };
	const { stories, order } = checked.ok;
	return { sha, spec: { ok: { spec: { dir, branch, sha, stories, ...(order.length > 0 ? { order } : {}) }, repos: plansOf(checked.ok, config.members, config.ci) } } };
}

/** One pass over every repo. Gives the configs that were readable. */
export async function intake(deps: IntakeDeps): Promise<ReadonlyMap<Slug, RepoConfig>> {
	const { machine, git, forge, locks, journal, now, log } = deps;
	const configs = new Map<Slug, RepoConfig>();
	const append = (id: StoryId, fact: Fact): void => journal.append(id, { ...fact, at: now() });

	const freeSlot = (): number => {
		const taken = new Set(
			journal.stories().flatMap((id) => {
				try {
					const story = fold(journal.read(id));
					return isOver(story, now()) ? [] : [story.work?.slot];
				} catch {
					return [];
				}
			}),
		);
		let slot = 1;
		while (taken.has(slot)) slot++;
		return slot;
	};

	/** Issues that are being taken right now. */
	let claiming = 0;
	/** Why another issue would only wait here, where another machine might have room. */
	const noRoom = (): string | null => {
		const { stories } = readAll(journal);
		if (outage(stories, now())) return "agents cannot work on this machine now, so it is not taken yet";
		const taken = taking(stories, now()) + claiming;
		return taken >= machine.cap ? `there is room for ${machine.cap} agents and all of it is taken, so it is not taken yet` : null;
	};

	async function reject(repo: Slug, issue: number, problems: readonly string[], sha: string | null, text = rejectedText(problems)): Promise<void> {
		const mark = `<!-- flywheel:spec:${createHash("sha256").update(JSON.stringify([sha, problems])).digest("hex").slice(0, 12)} -->`;
		log(`${repo}#${issue} cannot start: ${problems.join(" ")}`);
		if (deps.told.has(`${repo}#${issue}${mark}`)) return;
		await forge.say(repo, issue, mark, text);
		deps.told.add(`${repo}#${issue}${mark}`);
	}

	async function goOn(story: Story, home: Home, config: RepoConfig, issue: number): Promise<void> {
		if (!story.stop || !story.work) return;
		const { sha, spec } = await specOf(git, home.path, issue, config);
		// Without a branch to read, the spec it has still holds.
		const changed = sha !== null && sha !== story.work.spec.sha;
		if (changed && "problems" in spec) return reject(home.slug, issue, spec.problems, sha);
		const same = "ok" in spec && usesText(spec.ok.repos) === usesText(story.repos);
		if (changed && "ok" in spec && !same) {
			return reject(home.slug, issue, [`The spec now has other repos (${usesText(spec.ok.repos)}) than the story began with (${usesText(story.repos)}). Put \`Repos\` back as it was. To work with the new list, close this issue, and open it again once Flywheel has taken the label off: that starts a new story.`], sha);
		}
		append(story.id, { type: "resumed", limits: config.limits, ...("ok" in spec && same ? { repos: spec.ok.repos } : {}), ...(changed && "ok" in spec ? { work: { ...story.work, spec: spec.ok.spec } } : {}) });
		log(`${story.id} goes on${changed ? " with the changed spec" : ""}`);
	}

	async function open(home: Home, config: RepoConfig, number: number, byLabel: boolean, times: number): Promise<void> {
		// Asked for again: the list may be older than what this machine has just done to the issue.
		const issue: Issue | null = await forge.issue(home.slug, number);
		if (!issue?.open) return byLabel ? undefined : log(`${home.slug}#${number} is ${issue ? "closed" : "a PR, not an issue"}: nothing to start`);
		if (byLabel && !issue.labels.includes(config.label)) return;
		if (!config.public && (await forge.isPublic(home.slug))) return reject(home.slug, number, [`${home.slug} is public, and its config does not say \`public: true\``], null, publicText);
		// Thrown, so that a request stays and is taken up once there is room.
		if (deps.full !== null) throw new Error(deps.full);
		const { sha, spec } = await specOf(git, home.path, number, config);
		if ("problems" in spec) return reject(home.slug, number, spec.problems, sha);
		const why = noRoom();
		if (why !== null) throw new Error(why);
		// Counted before anything is waited for: other repos look for room at the same time.
		claiming++;
		try {
			await claim(home, config, issue, spec.ok, times);
		} finally {
			claiming--;
		}
	}

	async function claim(home: Home, config: RepoConfig, issue: Issue, spec: Spec, times: number): Promise<void> {
		const { number } = issue;
		if (!(await locks.take(home.path, number))) return log(`${home.slug}#${number} is worked on by another machine; if that one is gone, \`flywheel unlock ${home.slug} ${number}\` frees it`);
		const time = times + 1;
		const id = idOf(home.slug, number, time);
		const work: Work = {
			issue: { repo: home.slug, number, url: issue.url },
			title: issue.title,
			branch: `flywheel/${spec.spec.branch.slice(SPEC_BRANCH.length)}${time === 1 ? "" : `-${time}`}`,
			spec: spec.spec,
			slot: freeSlot(),
		};
		append(id, { type: "opened", story: id, home: HOME, repos: spec.repos, limits: config.limits, work });
		log(`${id} opened: ${issue.title}`);
	}

	async function serve(home: Home): Promise<void> {
		let fetched = true;
		try {
			// A run is being prepared in it. Two fetches at once get in each other's way.
			fetched = await deps.unlessBusy(home.path, () => git.remote(home.path, "fetch", "--quiet", "origin", "--prune"));
		} catch (error) {
			// The last fetch still says how the repo is set up, so work under way goes on.
			log(`${home.slug}: ${message(error)}`);
		}
		const loaded = await loadRepo(git, home);
		if ("problems" in loaded) {
			loaded.problems.forEach(log);
			const before = deps.lastGood.get(home.slug);
			if (!before) return;
			// Work under way goes on, and its time limits hold. Nothing new starts on a config that is out of date.
			log(`${home.slug}: work under way goes on with the config as it was before`);
			return void configs.set(home.slug, before);
		}
		const config = loaded.ok;
		deps.lastGood.set(home.slug, config);
		configs.set(home.slug, config);
		// A spec that was just pushed would seem to be missing. The next pass takes the issue.
		if (!fetched) return;

		const asked = deps.inbox.asked("go").flatMap(({ repo, issue }) => (repo === home.slug ? [issue] : []));
		let labelled: number[] = [];
		try {
			labelled = (await forge.labelled(home.slug, config.label)).map((issue) => issue.number).sort((a, b) => a - b);
			deps.away.delete(home.slug);
		} catch (error) {
			if (error instanceof Unreachable) deps.away.set(home.slug, { since: deps.away.get(home.slug)?.since ?? now(), why: message(error) });
			else deps.away.delete(home.slug);
			log(message(error));
		}
		for (const issue of new Set([...asked, ...labelled])) {
			try {
				const { story, times } = latest(journal, home.slug, issue);
				const byLabel = !asked.includes(issue);
				if (!story || isOver(story, now())) await open(home, config, issue, byLabel, times);
				else if (!byLabel) await goOn(story, home, config, issue);
				// A request is dropped once it is dealt with; trouble on the way keeps it.
				deps.inbox.clear(home.slug, issue);
			} catch (error) {
				log(`${home.slug}#${issue}: ${message(error)}`);
			}
		}
	}

	// Before the network is asked anything: an agent on the wrong track costs money every minute.
	for (const { repo, issue } of deps.inbox.asked("stop")) {
		try {
			const { story } = latest(journal, repo, issue);
			if (story && !story.stop && !isOver(story, now())) {
				append(story.id, { type: "stopped", reason: "you stopped it with `flywheel stop`", by: "dev" });
				log(`${story.id} stopped by the dev`);
			}
			deps.inbox.clear(repo, issue, "stop");
		} catch (error) {
			log(`${repo}#${issue}: ${message(error)}`);
		}
	}

	// Repos wait for the network, not for each other. Opening is still one at a time: it appends to disk and picks a slot without waiting in between.
	await Promise.all(machine.repos.map((home) => serve(home).catch((error) => log(`${home.slug}: ${message(error)}`))));
	return configs;
}
