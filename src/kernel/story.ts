import { isDeepStrictEqual } from "node:util";
import type { Cause, Effect, Limits, Millis, Observation, Pr, Recorded, RepoName, RepoPlan, RepoState, Role, RunEnd, RunId, StoryId, Work } from "./fact.ts";

export interface Run {
	readonly id: RunId;
	readonly role: Role;
	readonly cause: Cause;
	readonly retry: boolean;
	readonly startedAt: Millis;
	/** Nothing had been reviewed or pushed when it started: the only time ready-fast may skip review. */
	readonly firstPass: boolean;
	readonly end: (RunEnd & { readonly at: Millis }) | null;
	readonly answer: string | null;
}

/** An effect that was started and is not known to have finished. */
export interface Pending {
	readonly effect: Effect;
	readonly tries: number;
	readonly refusals: number;
	readonly lastTryAt: Millis;
	readonly error: string | null;
}

/** Everything known about a story. Only ever computed from its facts, never stored. */
export interface Story {
	readonly id: StoryId;
	readonly home: RepoName;
	readonly repos: readonly RepoPlan[];
	readonly limits: Limits;
	readonly work: Work | null;
	readonly openedAt: Millis;
	readonly runs: readonly Run[];
	readonly pending: Pending | null;
	/** Finished effects, by key. */
	readonly done: ReadonlyMap<string, Millis>;
	readonly prs: ReadonlyMap<RepoName, Pr>;
	readonly seen: ReadonlyMap<RepoName, { readonly state: RepoState; readonly at: Millis }>;
	readonly stop: { readonly reason: string; readonly at: Millis } | null;
	readonly stops: number;
	/** When the dev last said to go on; 0 before that. Budgets count from here. */
	readonly resumedAt: Millis;
}

export const lastRun = (story: Story): Run | null => story.runs.at(-1) ?? null;

export const isMerged = (story: Story, repo: RepoName): boolean => story.seen.get(repo)?.state.is === "merged";

const editRun = (story: Story, id: RunId, patch: Partial<Run>): Story => ({
	...story,
	runs: story.runs.map((run) => (run.id === id ? { ...run, ...patch } : run)),
});

function intend(story: Story, effect: Effect, at: Millis): Story {
	const next: Story = { ...story, pending: { effect, tries: 0, refusals: 0, lastTryAt: at, error: null } };
	if (effect.do !== "run") return next;
	const touched = story.runs.some((run) => run.end?.how === "reviewed") || [...story.done.keys()].some((key) => key.startsWith("push:"));
	const run: Run = { id: effect.run, role: effect.role, cause: effect.cause, retry: effect.retry, startedAt: at, firstPass: !touched, end: null, answer: null };
	return { ...next, runs: [...story.runs, run] };
}

function apply(story: Story, fact: Recorded): Story {
	const { at } = fact;
	switch (fact.type) {
		case "opened":
			throw new Error(`${story.id}: opened twice`);
		case "intended":
			return intend(story, fact.effect, at);
		case "done":
			return {
				...story,
				pending: null,
				done: new Map(story.done).set(fact.key, at),
				prs: fact.pr && story.pending?.effect.do === "propose" ? new Map(story.prs).set(story.pending.effect.repo, fact.pr) : story.prs,
			};
		case "failed": {
			const p = story.pending;
			if (!p) throw new Error(`${story.id}: ${fact.key} failed but was not pending`);
			return { ...story, pending: { ...p, tries: p.tries + 1, refusals: p.refusals + (fact.kind === "refused" ? 1 : 0), lastTryAt: at, error: fact.error } };
		}
		case "ended":
			return editRun(story, fact.run, { end: { ...fact.end, at } });
		case "answered":
			return editRun(story, fact.run, { answer: fact.text });
		case "seen":
			return { ...story, seen: new Map(story.seen).set(fact.repo, { state: fact.state, at }) };
		case "stopped": {
			// A run that never got off the ground is over too, or the story would wait for it forever.
			const p = story.pending;
			const base = p?.effect.do === "run" ? editRun(story, p.effect.run, { end: { how: "lost", why: p.error ?? "could not start", at } }) : story;
			return { ...base, pending: null, stop: { reason: fact.reason, at }, stops: story.stops + 1 };
		}
		case "resumed":
			return { ...story, pending: null, stop: null, resumedAt: at, limits: fact.limits ?? story.limits, repos: fact.repos ?? story.repos, work: fact.work ?? story.work };
	}
}

export function fold(facts: readonly Recorded[]): Story {
	const [first, ...rest] = facts;
	if (first?.type !== "opened") throw new Error("a journal starts with an opened fact");
	const story: Story = {
		id: first.story,
		home: first.home,
		repos: first.repos,
		limits: first.limits,
		work: first.work ?? null,
		openedAt: first.at,
		runs: [],
		pending: null,
		done: new Map(),
		prs: new Map(),
		seen: new Map(),
		stop: null,
		stops: 0,
		resumedAt: 0,
	};
	return rest.reduce(apply, story);
}

/** Whether an observation says anything the story does not know. Only news is recorded. */
export function isNews(story: Story, o: Observation): boolean {
	switch (o.type) {
		case "ended":
			return story.runs.some((run) => run.id === o.run && run.end === null);
		case "answered":
			return story.runs.some((run) => run.id === o.run && run.end?.how === "asked" && run.answer === null);
		case "seen":
			return !isMerged(story, o.repo) && !isDeepStrictEqual(story.seen.get(o.repo)?.state, o.state);
	}
}
