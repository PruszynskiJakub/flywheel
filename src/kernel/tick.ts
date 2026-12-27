import { backoff, decide } from "./decide.ts";
import type { Effect, Fact, Millis, Observation, Pr, Recorded, StoryId } from "./fact.ts";
import { diedEarly, fold, isNews, lastRun, launchedAt, type Story } from "./story.ts";

/** The only state Flywheel keeps. One writer: the watch. */
export interface Journal {
	stories(): readonly StoryId[];
	read(story: StoryId): readonly Recorded[];
	/** Durable once it returns. */
	append(story: StoryId, fact: Recorded): void;
}

/** Every story that can be read, and the ones that cannot: one damaged journal must not hide the rest. */
export function readAll(journal: Journal): { readonly stories: readonly Story[]; readonly broken: readonly { readonly id: StoryId; readonly why: string }[] } {
	const stories: Story[] = [];
	const broken: { id: StoryId; why: string }[] = [];
	for (const id of journal.stories()) {
		try {
			stories.push(fold(journal.read(id)));
		} catch (error) {
			broken.push({ id, why: message(error) });
		}
	}
	return { stories, broken };
}

/** Everything outside: agents, git, trackers and forges. */
export interface World {
	/** What can be seen now. A forge that cannot be reached is a `seen` fact saying so, not an error. */
	observe(story: Story): Promise<readonly Observation[]>;
	/**
	 * Must be safe to repeat. Throws Unreachable when the other side could not be asked. "not yet": it is under way, and
	 * is asked for again on the next pass.
	 */
	perform(story: Story, effect: Effect): Promise<{ readonly pr?: Pr } | void | "not yet">;
}

/** The other side could not be asked (network, VPN, expired login). Never counts as a refusal. */
export class Unreachable extends Error {}

export interface Deps {
	readonly journal: Journal;
	readonly world: World;
	readonly now: () => Millis;
	/** Agent runs at once, over all stories. */
	readonly cap: number;
	/** Measured only when an agent is about to start. Without it, agents start whatever the machine is doing. */
	readonly load?: () => Promise<Load>;
	/** Above this much of the processor in use, no agent starts. */
	readonly busyPercent?: number;
	readonly log: (line: string) => void;
}

/** An agent that has been alive this long got through to its model. */
const ALIVE = 2 * 60_000;

/** Agents that die before they do anything, wherever that happens. `until`: none starts before this. */
export interface Outage {
	/** When it began: names it. */
	readonly since: Millis;
	readonly until: Millis;
	readonly why: string;
	/** Deaths in a row. */
	readonly times: number;
	/** An agent has been started since the last death, and may yet show that the trouble is over. */
	readonly probing: boolean;
}

export interface Load {
	/** Of the processor, in percent. */
	readonly busy: number;
	/** Of the memory, in percent. Null: not known. */
	readonly freeMemory: number | null;
}

/** What an agent starts shows in the load only after a while. */
const SETTLES = 60_000;
/** The load may be the dev's own, and last all day. */
const LONGEST_HOLD = 10 * 60_000;
const LEAST_MEMORY = 10;
export const BUSY_PERCENT = 80;

/**
 * Why the next agent is held back for now, though there is a place for it. `since`: from when on its story has wanted it.
 * After ten minutes in which no agent started or ended one goes ahead all the same.
 */
export async function held(stories: readonly Story[], since: Millis, now: Millis, load: () => Promise<Load>, busyPercent = BUSY_PERCENT): Promise<{ readonly why: string; readonly load: Load | null } | null> {
	if (busyPercent >= 100) return null;
	const runs = stories.flatMap((story) => story.runs.map((run) => ({ end: run.end, startedAt: launchedAt(story, run) ?? run.startedAt })));
	if (runs.some(({ end, startedAt }) => end === null && now - startedAt < SETTLES)) return { why: "another agent has only just started", load: null };
	if (now - Math.max(since, ...runs.map(({ end, startedAt }) => end?.at ?? startedAt)) >= LONGEST_HOLD) return null;
	const is = await load();
	if (is.busy > busyPercent) return { why: "this machine is busy", load: is };
	return is.freeMemory !== null && is.freeMemory < LEAST_MEMORY ? { why: "this machine is short of memory", load: is } : null;
}

/** Stories that have an agent, or will want one as soon as they are moved on. The others wait for people or a forge. */
export const taking = (stories: readonly Story[], now: Millis): number =>
	stories.filter((story) => {
		const next = decide(story, now);
		return "do" in next || ("wait" in next && ["run", "retry", "agents"].includes(next.wait.for));
	}).length;

/** What keeps every agent on this machine from working, if anything does: they share one login and one plan. */
export function outage(stories: readonly Story[], now: Millis): Outage | null {
	const runs = stories.flatMap((story) => story.runs.map((run) => ({ run, story })));
	/** The last time an agent showed that agents can work. */
	let proof = 0;
	for (const { run, story } of runs) {
		const { end } = run;
		const launched = launchedAt(story, run);
		// One that is still being prepared shows nothing.
		if ((end?.how === "lost" && end.early) || (!end && launched === null)) continue;
		const at = end && (end.how !== "lost" || end.silent) ? end.at : (launched ?? run.startedAt) + ALIVE;
		if (at <= (end?.at ?? now)) proof = Math.max(proof, at);
	}
	// A story that is not going on would keep the trouble alive with nobody to show that it is over.
	const goesOn = (story: Story): boolean => story.stop === null && !["merged", "closed"].includes(story.seen.get(story.home)?.state.is ?? "");
	const deaths = runs.flatMap(({ run: { end }, story }) => (end?.how === "lost" && end.early && end.at > proof && goesOn(story) ? [{ at: end.at, why: end.why, story }] : [])).sort((a, b) => a.at - b.at);
	const [first, last] = [deaths[0], deaths.at(-1)];
	if (!first || !last) return null;
	// Six that die together are one sign, not six.
	const times = Math.max(...[...new Set(deaths.map(({ story }) => story))].map((id) => deaths.filter(({ story }) => story === id).length));
	return { since: first.at, until: last.at + backoff(times), why: last.why, times, probing: runs.some(({ run, story }) => run.end === null && (launchedAt(story, run) ?? now) >= last.at) };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Far above any real chain of effects: reaching it means the rules go round in circles. */
const MAX_STEPS = 100;

/** Moves one story on until it waits. Returns true when it wants to start a run and may not. */
async function advance(deps: Deps, id: StoryId, mayRun: boolean): Promise<boolean> {
	const record = (fact: Fact): void => deps.journal.append(id, { ...fact, at: deps.now() });
	for (let step = 0; step < MAX_STEPS; step++) {
		const story = fold(deps.journal.read(id));
		const decision = decide(story, deps.now());
		if ("wait" in decision || "over" in decision) return false;
		if ("stop" in decision) {
			record({ type: "stopped", reason: decision.stop });
			continue;
		}
		const effect = decision.do;
		if (story.pending?.effect.key !== effect.key) {
			if (effect.do === "run" && !mayRun) return true;
			record({ type: "intended", effect });
		}
		let result: { readonly pr?: Pr } | void | "not yet";
		try {
			result = await deps.world.perform(fold(deps.journal.read(id)), effect);
		} catch (error) {
			record({ type: "failed", key: effect.key, kind: error instanceof Unreachable ? "unreachable" : "refused", error: message(error) });
			continue;
		}
		if (result === "not yet") return false;
		record({ type: "done", key: effect.key, ...(result?.pr ? { pr: result.pr } : {}) });
	}
	throw new Error(`no rest after ${MAX_STEPS} steps`);
}

/** How many stories are looked at side by side. Each asks its forges several things at once. */
const LOOKS = 4;

/** Carries work out one after the other, in the order in which it comes. */
export function oneByOne(): <T>(work: () => Promise<T>) => Promise<T> {
	let line: Promise<unknown> = Promise.resolve();
	return (work) => {
		const mine = line.then(work);
		line = mine.catch(() => {});
		return mine;
	};
}

/** One pass over every story. They are looked at side by side, and moved on one by one, so the others go on while one forge is slow. It keeps nothing in memory between passes, so a restart is just the next pass. */
export async function tick(deps: Deps): Promise<void> {
	const wanting: Story[] = [];
	const all: StoryId[] = [];
	let live = 0;
	const inTurn = oneByOne();
	const move = async (id: StoryId): Promise<void> => {
		try {
			const before = fold(deps.journal.read(id));
			if ("over" in decide(before, deps.now())) return;
			const observed = await deps.world.observe(before);
			await inTurn(async () => {
				let story = before;
				for (const seen of observed) {
					if (!isNews(story, seen)) continue;
					deps.journal.append(id, { ...seen, at: deps.now() });
					story = fold(deps.journal.read(id));
				}
				if (await advance(deps, id, false)) wanting.push(fold(deps.journal.read(id)));
			});
		} catch (error) {
			deps.log(`${id}: ${message(error)}`);
		}
	};
	const ids = deps.journal.stories();
	const left = [...ids];
	await Promise.all(
		Array.from({ length: LOOKS }, async () => {
			for (let id = left.shift(); id !== undefined; id = left.shift()) await move(id);
		}),
	);
	for (const id of ids) {
		try {
			if (lastRun(fold(deps.journal.read(id)))?.end === null) live++;
			all.push(id);
		} catch {
			// Unreadable journal: logged above.
		}
	}
	// Work under way goes before new work; then the oldest first.
	const isNew = (story: Story): number => (story.runs.length === 0 ? 1 : 0);
	const trouble = outage(all.map((id) => fold(deps.journal.read(id))), deps.now());
	// One agent goes ahead to see whether it is over, from a story where none has died if there is one.
	const room = trouble === null ? deps.cap - live : trouble.probing || deps.now() < trouble.until ? 0 : Math.min(1, deps.cap - live);
	const died = (story: Story): number => (trouble ? diedEarly(story) : 0);
	wanting.sort((a, b) => died(a) - died(b) || isNew(a) - isNew(b) || a.openedAt - b.openedAt || a.id.localeCompare(b.id));
	for (const story of wanting.slice(0, Math.max(0, room))) {
		try {
			if (deps.load) {
				const now = all.map((id) => fold(deps.journal.read(id)));
				const hold = await held(now, deps.journal.read(story.id).at(-1)?.at ?? 0, deps.now(), deps.load, deps.busyPercent);
				if (hold) {
					deps.log(`no agent starts for now: ${hold.why}`);
					break;
				}
			}
			await advance(deps, story.id, true);
		} catch (error) {
			deps.log(`${story.id}: ${message(error)}`);
		}
	}
}
