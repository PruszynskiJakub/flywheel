import { decide } from "./decide.ts";
import type { Effect, Fact, Millis, Observation, Pr, Recorded, StoryId } from "./fact.ts";
import { fold, isNews, lastRun, type Story } from "./story.ts";

/** The only state Flywheel keeps. One writer: the watch. */
export interface Journal {
	stories(): readonly StoryId[];
	read(story: StoryId): readonly Recorded[];
	/** Durable once it returns. */
	append(story: StoryId, fact: Recorded): void;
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
		} catch {
			// Unreadable journal: logged above.
		}
	}
	// Work under way goes before new work; then the oldest first.
	const isNew = (story: Story): number => (story.runs.length === 0 ? 1 : 0);
	wanting.sort((a, b) => isNew(a) - isNew(b) || a.openedAt - b.openedAt || a.id.localeCompare(b.id));
	for (const story of wanting.slice(0, Math.max(0, deps.cap - live))) {
		try {
			await advance(deps, story.id, true);
		} catch (error) {
			deps.log(`${story.id}: ${message(error)}`);
		}
	}
}
