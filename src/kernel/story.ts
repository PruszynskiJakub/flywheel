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
	/** The run whose session it carries on. */
	readonly resumes: RunId | null;
}

/** A change the dev asked for once work was under way. It is a blocking finding until a reviewer closes it. */
export interface Wish {
	/** `D1`, `D2`: never the id of a reviewer's finding. */
	readonly id: string;
	readonly text: string;
	/** How many runs there were when it came. Only a later run was told of it. */
	readonly after: number;
}

/** An effect that was started and is not known to have finished. */
export interface Pending {
	readonly effect: Effect;
	readonly tries: number;
	readonly refusals: number;
	readonly lastTryAt: Millis;
	readonly error: string | null;
	/** From when on the other side could not be asked. Null: it could, or was not asked yet. */
	readonly unreachableSince: Millis | null;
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
	readonly stop: { readonly reason: string; readonly at: Millis; readonly by?: "dev" } | null;
	readonly stops: number;
	/** When the dev last said to go on; 0 before that. Budgets count from here. */
	readonly resumedAt: Millis;
	readonly wishes: readonly Wish[];
	/** Comments that were taken as an answer or a wish. */
	readonly heard: ReadonlySet<string>;
	/** What the dev asked for that no builder has been started on yet. It goes before everything else. */
	readonly wanted: Cause | null;
	/** What the dev has been told that the story waits for. */
	readonly told: ReadonlySet<string>;
}

export const lastRun = (story: Story): Run | null => story.runs.at(-1) ?? null;

/** When a run's agent was launched. Null while it is being prepared, and when it ended before that was recorded. */
export const launchedAt = (story: Story, run: Run): Millis | null => story.done.get(`run:${run.id}`) ?? null;

/** How many of the last runs in a row died before they used a tool. */
export function diedEarly(story: Story): number {
	const last = story.runs.findLastIndex((run) => !(run.end?.how === "lost" && run.end.early));
	return story.runs.length - 1 - last;
}

export const isSilent = (run: Run | undefined): boolean => run?.end?.how === "lost" && run.end.silent === true;

/** The spec is cut into slices, and no builder has been started on them yet. */
export function onlySliced(story: Story): boolean {
	const at = story.runs.findLastIndex((run) => run.end?.how === "finished");
	const end = story.runs[at]?.end;
	return end?.how === "finished" && end.outcome === "sliced" && !story.runs.slice(at).some((run) => run.cause.why === "slices");
}

export const isMerged = (story: Story, repo: RepoName): boolean => story.seen.get(repo)?.state.is === "merged";

/** The commit that Flywheel last pushed to a repo. */
export const pushedTo = (story: Story, repo: RepoName): string | null => [...story.done.keys()].findLast((key) => key.startsWith(`push:${repo}:`))?.slice(`push:${repo}:`.length) ?? null;

/** Repos whose PR is at a commit that Flywheel never pushed. */
export const pushedByOthers = (story: Story): RepoName[] => [...story.seen].flatMap(([repo, { state }]) => (state.is === "open" && !story.done.has(`push:${repo}:${state.head}`) ? [repo] : []));

const editRun = (story: Story, id: RunId, patch: Partial<Run>): Story => ({
	...story,
	runs: story.runs.map((run) => (run.id === id ? { ...run, ...patch } : run)),
});

function intend(story: Story, effect: Effect, at: Millis): Story {
	const next: Story = { ...story, pending: { effect, tries: 0, refusals: 0, lastTryAt: at, error: null, unreachableSince: null } };
	if (effect.do !== "run") return next;
	const touched = story.runs.some((run) => run.end?.how === "reviewed") || [...story.done.keys()].some((key) => key.startsWith("push:"));
	const run: Run = { id: effect.run, role: effect.role, cause: effect.cause, retry: effect.retry, startedAt: at, firstPass: !touched, end: null, answer: null, resumes: effect.resumes };
	// What is wanted goes before any other run, so this is the builder that is given it.
	return { ...next, runs: [...story.runs, run], wanted: null };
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
			// Before runs were prepared in the background, the start of a run could still fail after its end was known.
			if (!p && story.runs.some((run) => run.end && fact.key === `run:${run.id}`)) return story;
			if (!p) throw new Error(`${story.id}: ${fact.key} failed but was not pending`);
			return { ...story, pending: { ...p, tries: p.tries + 1, refusals: p.refusals + (fact.kind === "refused" ? 1 : 0), lastTryAt: at, error: fact.error, unreachableSince: fact.kind === "refused" ? null : (p.unreachableSince ?? at) } };
		}
		case "ended":
			// It may end before its start was recorded as done, or be given up while it is prepared. There is nothing left to start.
			return { ...editRun(story, fact.run, { end: { ...fact.end, at } }), pending: story.pending?.effect.key === `run:${fact.run}` ? null : story.pending };
		case "answered":
			return { ...editRun(story, fact.run, { answer: fact.text }), heard: new Set([...story.heard, ...(fact.from ?? [])]) };
		case "wished": {
			const wish: Wish = { id: `D${story.wishes.length + 1}`, text: fact.text, after: story.runs.length };
			const ids = [...(story.wanted?.why === "wish" ? story.wanted.ids : []), wish.id];
			return {
				...story,
				wishes: [...story.wishes, wish],
				heard: new Set(story.heard).add(fact.from),
				wanted: story.wanted?.why === "respec" ? story.wanted : { why: "wish", ids },
				// Asking for something is also saying to go on.
				pending: story.stop ? null : story.pending,
				stop: null,
				resumedAt: at,
			};
		}
		case "told":
			return { ...story, told: new Set(story.told).add(fact.about) };
		case "seen": {
			// The words may change while it stays out of reach. It has been so since the first of them.
			const before = story.seen.get(fact.repo);
			const since = before?.state.is === "unreachable" && fact.state.is === "unreachable" ? before.at : at;
			return { ...story, seen: new Map(story.seen).set(fact.repo, { state: fact.state, at: since }) };
		}
		case "stopped": {
			// A run that never got off the ground is over too, or the story would wait for it forever.
			const p = story.pending;
			const base = p?.effect.do === "run" ? editRun(story, p.effect.run, { end: { how: "lost", why: p.error ?? "could not start", at } }) : story;
			return { ...base, pending: null, stop: { reason: fact.reason, at, ...(fact.by ? { by: fact.by } : {}) }, stops: story.stops + 1 };
		}
		case "resumed": {
			const theirs = pushedByOthers(story);
			const wanted: Cause | null = fact.work ? { why: "respec" } : (story.wanted ?? (theirs.length > 0 ? { why: "pushed", repos: theirs } : null));
			return { ...story, pending: null, stop: null, resumedAt: at, limits: fact.limits ?? story.limits, repos: fact.repos ?? story.repos, work: fact.work ?? story.work, wanted };
		}
		default:
			// From a newer Flywheel. To go on without it would be a guess.
			throw new Error(`${story.id}: this version of Flywheel does not know the fact "${(fact satisfies never as Recorded).type}"`);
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
		wishes: [],
		heard: new Set(),
		wanted: null,
		told: new Set(),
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
		case "wished":
			return !story.heard.has(o.from);
		case "seen":
			return !isMerged(story, o.repo) && !isDeepStrictEqual(story.seen.get(o.repo)?.state, o.state);
	}
}
