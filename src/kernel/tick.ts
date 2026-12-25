import { backoff, decide } from "./decide.ts";
import type { Effect, Fact, Millis, Observation, Pr, Recorded, StoryId } from "./fact.ts";
import { diedEarly, fold, isNews, lastRun, type Story } from "./story.ts";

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
	/** Must be safe to repeat. Throws Unreachable when the other side could not be asked. */
	perform(story: Story, effect: Effect): Promise<{ readonly pr?: Pr } | void>;
}

/** The other side could not be asked (network, VPN, expired login). Never counts as a refusal. */
export class Unreachable extends Error {}

export interface Deps {
	readonly journal: Journal;
	readonly world: World;
	readonly now: () => Millis;
	/** Agent runs at once, over all stories. */
	readonly cap: number;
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
	for (const { run } of runs) {
		const { end } = run;
		if (end?.how === "lost" && end.early) continue;
		const at = end && (end.how !== "lost" || end.silent) ? end.at : run.startedAt + ALIVE;
		if (at <= (end?.at ?? now)) proof = Math.max(proof, at);
	}
	// A story that is not going on would keep the trouble alive with nobody to show that it is over.
	const goesOn = (story: Story): boolean => story.stop === null && !["merged", "closed"].includes(story.seen.get(story.home)?.state.is ?? "");
	const deaths = runs.flatMap(({ run: { end }, story }) => (end?.how === "lost" && end.early && end.at > proof && goesOn(story) ? [{ at: end.at, why: end.why, story }] : [])).sort((a, b) => a.at - b.at);
	const [first, last] = [deaths[0], deaths.at(-1)];
	if (!first || !last) return null;
	// Six that die together are one sign, not six.
	const times = Math.max(...[...new Set(deaths.map(({ story }) => story))].map((id) => deaths.filter(({ story }) => story === id).length));
	return { since: first.at, until: last.at + backoff(times), why: last.why, times, probing: runs.some(({ run }) => run.end === null && run.startedAt >= last.at) };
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
		let result: { readonly pr?: Pr } | void;
		try {
			result = await deps.world.perform(fold(deps.journal.read(id)), effect);
		} catch (error) {
			record({ type: "failed", key: effect.key, kind: error instanceof Unreachable ? "unreachable" : "refused", error: message(error) });
			continue;
		}
		record({ type: "done", key: effect.key, ...(result?.pr ? { pr: result.pr } : {}) });
	}
	throw new Error(`no rest after ${MAX_STEPS} steps`);
}

/** One pass over every story. It keeps nothing in memory between passes, so a restart is just the next pass. */
export async function tick(deps: Deps): Promise<void> {
	const wanting: Story[] = [];
	const all: StoryId[] = [];
	let live = 0;
	for (const id of deps.journal.stories()) {
		try {
			let story = fold(deps.journal.read(id));
			if (!("over" in decide(story, deps.now()))) {
				for (const seen of await deps.world.observe(story)) {
					if (!isNews(story, seen)) continue;
					deps.journal.append(id, { ...seen, at: deps.now() });
					story = fold(deps.journal.read(id));
				}
				if (await advance(deps, id, false)) wanting.push(fold(deps.journal.read(id)));
			}
		} catch (error) {
			deps.log(`${id}: ${message(error)}`);
		}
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
			await advance(deps, story.id, true);
		} catch (error) {
			deps.log(`${story.id}: ${message(error)}`);
		}
	}
}
