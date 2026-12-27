import type { Effect, Fact, Limits, Millis, Observation, Pr, Recorded, RepoPlan, RepoState, Revision, RunEnd, StoryId } from "../src/kernel/fact.ts";
import { fold, type Story } from "../src/kernel/story.ts";
import { type Deps, type Journal, tick, Unreachable, type World } from "../src/kernel/tick.ts";

export const MINUTE = 60_000;
export const LIMITS: Limits = { retries: 2, continues: 3, reviewRounds: 5, sameFindingRounds: 3, ciMinutes: 60, silentMinutes: 10 };

export const ONE_REPO: RepoPlan[] = [{ name: "home", access: "changes", after: [], ci: true }];
export const HUB: RepoPlan[] = [
	{ name: "api", access: "changes", after: [], ci: true },
	{ name: "app", access: "changes", after: [], ci: true },
	{ name: "guide", access: "reads", after: [], ci: false },
	{ name: "home", access: "changes", after: ["api", "app"], ci: false },
];

type RunEffect = Extract<Effect, { do: "run" }>;
export type Agent = (run: RunEffect, sim: Sim) => RunEnd | Promise<RunEnd>;
type OpenPr = { -readonly [K in keyof Extract<RepoState, { is: "open" }>]: Extract<RepoState, { is: "open" }>[K] };

export const finished = (sim: Sim, outcome: Extract<RunEnd, { how: "finished" }>["outcome"] = "ready"): RunEnd => ({
	how: "finished",
	outcome,
	summary: `${outcome} summary`,
	revision: sim.build(),
});
/** Recording a round commits review.md in home: a new head there, the same content. */
export const reviewed = (sim: Sim, open: Extract<RunEnd, { how: "reviewed" }>["open"] = []): RunEnd => ({ how: "reviewed", open, revision: sim.bookkeep() });
export const goodAgent: Agent = (run, sim) => (run.role === "builder" ? finished(sim) : reviewed(sim));

export class MemoryJournal implements Journal {
	readonly facts = new Map<StoryId, Recorded[]>();
	appends = 0;
	/** The watch dies at this append (1-based), before or after the fact is on disk. */
	crash: { at: number; when: "before" | "after" } | null = null;
	stories = (): StoryId[] => [...this.facts.keys()];
	read = (id: StoryId): Recorded[] => this.facts.get(id) ?? [];
	append = (id: StoryId, fact: Recorded): void => {
		this.appends++;
		const dies = this.crash?.at === this.appends ? this.crash.when : null;
		if (dies === "before") throw new Error("crash");
		// Through JSON, as on disk.
		this.facts.set(id, [...this.read(id), JSON.parse(JSON.stringify(fact)) as Recorded]);
		if (dies === "after") throw new Error("crash");
	};
}

/** The outside world for one story, with a person who merges every PR that is ready. */
export class Sim implements World {
	readonly journal = new MemoryJournal();
	now: Millis = 1_000 * MINUTE;
	cap = 6;
	logs: string[] = [];

	/** Every change made outside, in order. Asking twice for the same result changes nothing. */
	readonly changes: string[] = [];
	readonly prs = new Map<string, { number: number; draft: boolean; state: "open" | "merged" | "closed"; open: OpenPr }>();
	readonly branches = new Map<string, string>();
	readonly launched = new Map<string, { effect: RunEffect; end: RunEnd | null }>();
	readonly down = new Set<string>();
	/** How many times a run is "not yet" there. In memory, so a watch that died begins again. */
	slow = 0;
	readonly preparing = new Map<string, number>();
	/** Makes an effect fail: null lets it through. */
	refuse: (effect: Effect) => string | null = () => null;
	/** CI for a new head. */
	ci: (repo: string, sha: string) => "none" | "pending" | "green" | "red" = () => "green";
	personMerges = true;
	/** Agents keep working: no run ends. */
	busy = false;
	reply: string | null = null;

	private version = 0;
	private notes = 0;

	constructor(
		readonly repos: readonly RepoPlan[],
		readonly agent: Agent = goodAgent,
		readonly id: StoryId = "acme/home#1",
	) {
		this.record({ type: "opened", story: id, home: "home", repos, limits: LIMITS });
	}

	record(fact: Fact): void {
		this.journal.append(this.id, { ...fact, at: this.now });
	}
	get story(): Story {
		return fold(this.journal.read(this.id));
	}
	get deps(): Deps {
		return { journal: this.journal, world: this, now: () => this.now, cap: this.cap, log: (line) => this.logs.push(line) };
	}

	build(): Revision {
		this.version++;
		return this.revision();
	}
	bookkeep(): Revision {
		this.notes++;
		return this.revision();
	}
	private revision(): Revision {
		const heads = this.repos.filter((r) => r.access === "changes").map((r) => [r.name, r.name === "home" ? `v${this.version}.${this.notes}` : `v${this.version}`]);
		return { heads: Object.fromEntries(heads), content: `v${this.version}` };
	}

	async observe(story: Story): Promise<Observation[]> {
		const out: Observation[] = [];
		for (const run of story.runs) {
			const real = this.launched.get(run.id);
			const pr = this.prs.get("home");
			if (run.end === null && !real && pr?.state === "closed") out.push({ type: "ended", run: run.id, end: { how: "lost", why: "given up" } });
			if (run.end === null && real && (story.stop || pr?.state === "closed")) {
				out.push({ type: "ended", run: run.id, end: (real.end ??= { how: "lost", why: "halted" }) });
				continue;
			}
			// An agent ends once and for all: its result is a file, read again until it is recorded.
			if (run.end === null && real && !this.busy) out.push({ type: "ended", run: run.id, end: (real.end ??= await this.agent(real.effect, this)) });
			if (run.end?.how === "asked" && this.reply !== null) out.push({ type: "answered", run: run.id, text: this.reply });
		}
		for (const [repo, pr] of this.prs) {
			if (this.down.has(repo)) {
				out.push({ type: "seen", repo, state: { is: "unreachable", cause: "VPN is off" } });
				continue;
			}
			if (this.personMerges && !pr.draft && pr.state === "open" && pr.open.merge === "clean") pr.state = "merged";
			out.push({ type: "seen", repo, state: pr.state === "open" ? { ...pr.open } : { is: pr.state } });
		}
		return out;
	}

	async perform(_story: Story, effect: Effect): Promise<{ readonly pr?: Pr } | void | "not yet"> {
		const why = this.refuse(effect);
		if (why !== null) throw new Error(why);
		if ("repo" in effect && this.down.has(effect.repo)) throw new Unreachable("VPN is off");
		const change = (what: string): void => void this.changes.push(what);
		switch (effect.do) {
			case "run":
				if (this.launched.has(effect.run)) return;
				if ((this.preparing.get(effect.run) ?? 0) < this.slow) {
					this.preparing.set(effect.run, (this.preparing.get(effect.run) ?? 0) + 1);
					return "not yet";
				}
				this.launched.set(effect.run, { effect, end: null });
				return change(effect.key);
			case "say":
			case "release":
				if (!this.changes.includes(effect.key)) change(effect.key);
				return;
			case "push": {
				if (this.branches.get(effect.repo) === effect.sha) return;
				this.branches.set(effect.repo, effect.sha);
				const pr = this.prs.get(effect.repo);
				if (pr) Object.assign(pr.open, { head: effect.sha, merge: "clean", ci: this.ci(effect.repo, effect.sha) });
				return change(effect.key);
			}
			case "propose": {
				let pr = this.prs.get(effect.repo);
				if (!pr) {
					pr = {
						number: this.prs.size + 1,
						draft: true,
						state: "open",
						open: { is: "open", head: effect.sha, merge: "clean", ci: this.ci(effect.repo, effect.sha), failing: [] },
					};
					this.prs.set(effect.repo, pr);
					change(`open:${effect.repo}`);
				}
				return { pr: { number: pr.number, url: `https://forge/${effect.repo}/${pr.number}` } };
			}
			case "ready": {
				const pr = this.prs.get(effect.repo);
				if (!pr) throw new Error("no such PR");
				if (pr.draft) change(`ready:${effect.repo}`);
				pr.draft = false;
			}
		}
	}

	/** One pass of the watch, a minute later. */
	async pass(times = 1, minutes = 1): Promise<void> {
		for (let i = 0; i < times; i++) {
			this.now += minutes * MINUTE;
			await tick(this.deps);
		}
	}
}
