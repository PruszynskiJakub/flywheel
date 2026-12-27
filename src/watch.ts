/** The one long-running process: every pass takes in new work, then moves every story on. */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { Exec } from "./exec.ts";
import { githubApi } from "./forge/api.ts";
import { github } from "./forge/github.ts";
import { gitlab, gitlabApi } from "./forge/gitlab.ts";
import type { Pulls, Target } from "./forge/pulls.ts";
import { diskText, freePercent } from "./disk.ts";
import { type Git, gitWith } from "./git/git.ts";
import { workspaces } from "./git/workspace.ts";
import { HOME, type Home, loadMachine, type MachineConfig, type RepoConfig, rolesOf } from "./intake/config.ts";
import { inbox, intake, type IntakeDeps, isOver, repoOfStory } from "./intake/intake.ts";
import { issueLocks } from "./intake/lock.ts";
import { onlyToMerge } from "./kernel/decide.ts";
import type { Millis, StoryId } from "./kernel/fact.ts";
import { fold } from "./kernel/story.ts";
import { type Journal, outage, readAll, tick, type World, type Load } from "./kernel/tick.ts";
import { preparations, type Preparations } from "./run/preparations.ts";
import { type Assignment, folderOf, runs, runsOf } from "./run/runs.ts";
import { boxOf, withinBox } from "./run/sandbox.ts";
import { LONG_AWAY, type News, notify, outOfReach, waitsForDev } from "./notify.ts";
import { ownSecrets } from "./secrets.ts";
import { fileJournal } from "./store/file-journal.ts";
import { world } from "./world.ts";

export const flywheelHome = (env: Readonly<Record<string, string | undefined>> = process.env): string => env.FLYWHEEL_HOME || join(env.HOME ?? "", ".flywheel");
export const journalOf = (home: string): Journal => fileJournal(join(home, "journal"));

/** Names this machine in the locks it takes. Random: it ends up on GitHub, and a host name is nobody's business. */
function machineId(home: string): string {
	const file = join(home, "machine-id");
	if (!existsSync(file)) writeFileSync(file, `machine-${crypto.randomUUID()}\n`);
	return readFileSync(file, "utf8").trim();
}
/** For looking at locks: a machine that never took one has no name yet, and gets none by this. */
export const locksSeenBy = (home: string, git: Git): Pick<ReturnType<typeof issueLocks>, "held" | "breakOpen"> => issueLocks(git, existsSync(join(home, "machine-id")) ? machineId(home) : "");

/** A story's work, with the configs as they are now, so that a fixed check or another model counts from the next run. */
function assignmentOf(home: string, id: StoryId, journal: Journal, machine: MachineConfig, configs: ReadonlyMap<string, RepoConfig>): Assignment {
	const { work, repos: plans } = fold(journal.read(id));
	const slug = repoOfStory(id);
	const repo: Home | undefined = machine.repos.find((r) => r.slug === slug);
	const config = configs.get(slug);
	if (!work) throw new Error("its journal does not say what the work is");
	if (!repo) throw new Error(`${slug} is not in the machine config any more`);
	if (!config) throw new Error(`the config of ${slug} cannot be read`);
	const roles = rolesOf(config, machine);
	if ("problems" in roles) throw new Error(roles.problems.join("; "));
	const repos = plans.map(({ name }): Assignment["repos"][number] => {
		if (name === HOME) return { name, slug, gitlab: null, clone: repo.path, origin: null, base: config.base, checks: config.checks, wall: null };
		const member = config.members.find((m) => m.name === name);
		if (!member) throw new Error(`${name} is not a member of ${slug} any more`);
		// The same place as the MVP's: one clone per repo, for every story and home on this machine.
		const folder = [...(member.gitlab === null ? [] : [member.gitlab]), ...member.slug.split("/")].join("__");
		return { name, slug: member.slug, gitlab: member.gitlab, clone: join(home, "clones", folder), origin: member.origin, base: member.base, checks: member.checks, wall: { slug, issue: work.issue.number } };
	});
	const from = config.ports.base + (work.slot - 1) * config.ports.step;
	return {
		title: work.title,
		issue: work.issue,
		dir: join(home, "stories", folderOf(id)),
		branch: work.branch,
		home: HOME,
		repos,
		order: work.spec.order ?? [],
		specDir: work.spec.dir,
		spec: { branch: work.spec.branch, sha: work.spec.sha },
		label: config.label,
		stories: work.spec.stories,
		protected: config.protected,
		rules: config.rules.map((file) => `${HOME}/${file}`),
		executors: roles.ok,
		skills: machine.skills,
		runMinutes: config.runMinutes,
		stallMinutes: config.stallMinutes,
		ports: { from, to: from + config.ports.step - 1 },
	};
}

/** Each repo's PRs, on GitHub or on its GitLab. */
export const pullsWith = (exec: Exec, bins: Pick<MachineConfig["bins"], "gh" | "glab">) => ({ gitlab: host }: Pick<Target, "gitlab">): Pulls =>
	host === null ? github(githubApi(exec, bins.gh)) : gitlab(gitlabApi(exec, host, bins.glab));

export interface WatchDeps {
	readonly home: string;
	readonly exec: Exec;
	readonly now: () => Millis;
	readonly log: (line: string) => void;
	/** How agents call Flywheel. */
	readonly self?: readonly string[];
	/** How much of the disk is free, in percent. */
	readonly free?: (dir: string) => number;
	/** How busy the machine is. Without it, agents are never held back for that. */
	readonly load?: () => Promise<Load>;
	/** The runs that are being prepared. */
	readonly preparing?: Preparations;
}

const DAY = 24 * 60 * 60_000;
/** How often a story is looked at that only waits for a merge. It may wait for days, and each look takes from what GitHub allows in an hour. */
const REST = 5 * 60_000;

/** One pass. The configs are read each time, so a change needs no restart. */
export function passes({ home, exec, now, log, self, free = freePercent, load, preparing = preparations() }: WatchDeps): () => Promise<{ readonly pollSeconds: number }> {
	mkdirSync(home, { recursive: true });
	const journal = journalOf(home);
	const told = new Set<string>();
	/** When each story was last looked at. After a restart all are looked at once more. */
	const looked = new Map<StoryId, Millis>();
	/** The configs as they were when they could last be read: a typo must not stop the work, or free agents of their time limits. */
	let lastMachine: MachineConfig | null = null;
	const lastGood = new Map<string, RepoConfig>();
	/** Outages the dev has been told of, and how often telling them something has failed. */
	const outages = new Set<Millis>();
	const failures = new Map<string, number>();
	/** Homes whose issues cannot be asked for. A story that waits for the same reason keeps that in its journal. */
	const away: IntakeDeps["away"] = new Map();
	const toldAway = new Set<string>();
	/** A trouble that lasts is told once, not on every pass. */
	let before = new Set<string>();

	/** Tells the dev what has begun to wait for them. A story's journal says what they have been told. */
	async function tellDev(command: string, log: (line: string) => void): Promise<void> {
		const send = async (key: string, title: string, news: News, record: () => void): Promise<void> => {
			try {
				await notify(exec, command, title, news);
			} catch (error) {
				log(`notify failed: ${error instanceof Error ? error.message : String(error)}`);
				const times = (failures.get(key) ?? 0) + 1;
				failures.set(key, times);
				if (times < 3) return;
			}
			failures.delete(key);
			record();
		};
		// A broken one is told where the stories are moved on.
		const { stories } = readAll(journal);
		for (const story of stories) {
			const news = waitsForDev(story, now());
			if (news && !story.told.has(news.about)) await send(`${story.id} ${news.about}`, `${story.id} ${story.work?.title ?? ""}`.trim(), news, () => journal.append(story.id, { type: "told", about: news.about, at: now() }));
		}
		// Once may be chance.
		const trouble = outage(stories, now());
		if (trouble && trouble.times > 1 && !outages.has(trouble.since)) await send(`agents ${trouble.since}`, "Flywheel cannot run agents", { about: "agents", what: "agents", text: trouble.why, url: "" }, () => outages.add(trouble.since));

		const unreachable = [
			...stories.flatMap((story) => {
				const out = outOfReach(story, now());
				const about = `unreachable:${out?.since}`;
				return out && !story.told.has(about) ? [{ ...out, record: () => journal.append(story.id, { type: "told", about, at: now() }) }] : [];
			}),
			...[...away].flatMap(([slug, out]) => {
				const about = `${slug} ${out.since}`;
				return toldAway.has(about) ? [] : [{ ...out, record: () => void toldAway.add(about) }];
			}),
		].sort((a, b) => a.since - b.since);
		const [first] = unreachable;
		// One login or network keeps them all waiting as a rule, so one message is for all, also for those that began later.
		if (first && now() - first.since >= LONG_AWAY) await send(`unreachable ${first.since}`, "Flywheel cannot reach what it needs", { about: "unreachable", what: "unreachable", text: first.why, url: "" }, () => unreachable.forEach(({ record }) => record()));
	}

	return async () => {
		const lines = new Set<string>();
		const tell = (line: string): void => {
			if (!before.has(line) && !lines.has(line)) log(line);
			lines.add(line);
		};
		try {
			const loaded = loadMachine(home);
			if ("problems" in loaded) {
				loaded.problems.forEach(tell);
				if (!lastMachine) return { pollSeconds: 30 };
				tell("work goes on with the machine config as it was before");
			} else lastMachine = loaded.ok;
			const machine: MachineConfig = lastMachine;
			const git = gitWith(exec, machine.bins.git);
			const hosts = new Set<string>();
			const own = ownSecrets(exec, { gh: machine.bins.gh, glab: machine.bins.glab, hosts });
			const w = workspaces(git, own, withinBox(exec, machine.sandbox === "none" ? null : boxOf({ repos: [], home: "", tmp: "", mayRead: machine.mayRead, mayWrite: machine.mayWrite }), machine.bins.git));
			const forge = github(githubApi(exec, machine.bins.gh));
			const locks = issueLocks(git, machineId(home));
			const configs = await intake({ machine, git, forge, locks, journal, inbox: inbox(home), now, log: tell, told, lastGood, away, unlessBusy: preparing.unlessBusy, full: diskText(free(home), machine.minFreePercent) });
			for (const { members } of configs.values()) for (const { gitlab } of members) if (gitlab !== null) hosts.add(gitlab);
			const assignment = (id: StoryId): Assignment => assignmentOf(home, id, journal, machine, configs);
			const real = world({ assignment, w, forge, pullsAt: pullsWith(exec, machine.bins), locks, own, log: tell, runs: runs({ home, assignment, w, now, preparing, ...(self ? { self } : {}) }) });
			const heard: World = {
				async observe(story) {
					const at = now();
					if (onlyToMerge(story, at) && at - (looked.get(story.id) ?? 0) < REST) return [];
					const seen = await real.observe(story);
					looked.set(story.id, at);
					return seen;
				},
				perform(story, effect) {
					// Asked for again on every pass while it is prepared.
					if (effect.do !== "run" || !preparing.has(story.id)) log(`${story.id} ${effect.key}`);
					return real.perform(story, effect);
				},
			};
			await tick({ journal, world: heard, now, cap: machine.cap, busyPercent: machine.busyPercent, ...(load ? { load } : {}), log: tell });
			if (machine.notify !== null) await tellDev(machine.notify, tell);
			for (const story of readAll(journal).stories) {
				// The journal stays: it is small, and it is the only record of how the work went.
				if (now() - (journal.read(story.id).at(-1)?.at ?? 0) > machine.retentionDays * DAY && isOver(story, now())) rmSync(runsOf(home, story.id), { recursive: true, force: true });
			}
			return { pollSeconds: machine.pollSeconds };
		} catch (error) {
			tell(`this pass failed: ${error instanceof Error ? error.message : String(error)}`);
			return { pollSeconds: 30 };
		} finally {
			before = lines;
		}
	};
}

/** The MVP keeps its pid in the same file, so the two never run at once. */
const lockFile = (home: string): string => join(home, "watch.lock");

/** Whether the process began after the lock was written: then the pid has been given to another program, as after a restart of the machine. */
function isYounger(pid: number, file: string): boolean {
	const { stdout } = Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
	// To the second, and the lock is written right after the start.
	return Date.parse(`${stdout.toString().trim()} UTC`) > statSync(file).mtimeMs + 2000;
}

/** The pid of the watch that is running, if one is. */
export function watching(home: string): number | null {
	const file = lockFile(home);
	const pid = existsSync(file) ? Number.parseInt(readFileSync(file, "utf8"), 10) : Number.NaN;
	if (!(pid > 0)) return null;
	try {
		process.kill(pid, 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EPERM") return null;
	}
	return isYounger(pid, file) ? null : pid;
}

function takeWatch(home: string): boolean {
	mkdirSync(home, { recursive: true });
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const fd = openSync(lockFile(home), "wx");
			writeSync(fd, `${process.pid}\n`);
			closeSync(fd);
			return true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		if (watching(home) !== null) return false;
		rmSync(lockFile(home), { force: true });
	}
	return false;
}

export async function watch(deps: Omit<WatchDeps, "log" | "now" | "preparing">, once: boolean, stop: AbortSignal): Promise<void> {
	const { home } = deps;
	if (!takeWatch(home)) throw new Error(`another watch is running (pid ${watching(home)})`);
	const log = (line: string): void => {
		const text = `${new Date().toISOString().slice(0, 19)}Z ${line}`;
		console.log(text);
		appendFileSync(join(home, "watch.log"), `${text}\n`);
	};
	/** Ends the wait for the next pass. */
	let wake = (): void => {};
	/** A run was launched, or failed to be, since the last pass began. It is recorded at once: its clock starts there. */
	let news = false;
	const preparing = preparations(() => {
		news = true;
		wake();
	});
	// At once: a pass may still have a while to go.
	const close = (): void => {
		void preparing.close();
		wake();
	};
	stop.addEventListener("abort", close, { once: true });
	try {
		const pass = passes({ ...deps, now: Date.now, log, preparing });
		do {
			news = false;
			const { pollSeconds } = await pass();
			if (once) await preparing.settled();
			if (once || stop.aborted) break;
			if (news) continue;
			await new Promise<void>((done) => {
				const timer = setTimeout(done, pollSeconds * 1000);
				wake = () => (clearTimeout(timer), done());
			});
		} while (!stop.aborted);
	} finally {
		stop.removeEventListener("abort", close);
		await preparing.close();
		rmSync(lockFile(home), { force: true });
	}
}
