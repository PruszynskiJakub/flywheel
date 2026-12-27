import type { Cause, Effect, Millis, Note, Repair, RepoName, RepoPlan, Revision, Role, RunId } from "./fact.ts";
import { diedEarly, isMerged, isSilent, lastRun, type Pending, type Run, type Story } from "./story.ts";

export type Wait =
	| { readonly for: "run"; readonly run: RunId }
	| { readonly for: "answer"; readonly run: RunId }
	| { readonly for: "dev"; readonly reason: string }
	| { readonly for: "forge"; readonly repo: RepoName; readonly cause: string }
	| { readonly for: "ci"; readonly repos: readonly RepoName[] }
	| { readonly for: "merge"; readonly repos: readonly RepoName[] }
	/** Agents die before they do anything, as when the login has expired. */
	| { readonly for: "agents"; readonly until: Millis; readonly error: string }
	| { readonly for: "retry"; readonly key: string; readonly until: Millis; readonly error: string };

export type Decision =
	| { readonly do: Effect }
	| { readonly wait: Wait }
	| { readonly stop: string }
	| { readonly over: "merged" | "closed" };

export const MAX_REFUSALS = 3;
const MINUTE = 60_000;
export const backoff = (tries: number): Millis => Math.min(MINUTE * 2 ** (tries - 1), 15 * MINUTE);

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

const say = (note: Note, about: string): Effect => ({ key: `say:${note}:${about}`, do: "say", note, about });
const push = (repo: RepoName, sha: string): Effect => ({ key: `push:${repo}:${sha}`, do: "push", repo, sha });
const propose = (repo: RepoName, sha: string): Effect => ({ key: `propose:${repo}:${sha}`, do: "propose", repo, sha });
const ready = (repo: RepoName, sha: string): Effect => ({ key: `ready:${repo}:${sha}`, do: "ready", repo, sha });

function start(story: Story, role: Role, cause: Cause, more: { retry?: boolean; resumes?: RunId | null } = {}): Decision {
	const run = `${story.runs.length + 1}-${role}`;
	return { do: { key: `run:${run}`, do: "run", run, role, cause, retry: more.retry ?? false, resumes: more.resumes ?? null } };
}

/** Runs since the dev last said to go on: what the budgets count. */
const counted = (story: Story): readonly Run[] => story.runs.filter((run) => run.startedAt >= story.resumedAt);

function retry(story: Story, role: Role, cause: Cause, what: string): Decision {
	const used = counted(story).filter((run) => run.retry && !(run.end?.how === "lost" && run.end.early)).length;
	if (used < story.limits.retries) return start(story, role, cause, { retry: true });
	return { stop: `${what}; no retries left (${used}/${story.limits.retries} used)` };
}

function again(pending: Pending, now: Millis): Decision {
	const { effect, refusals, tries, lastTryAt } = pending;
	const error = pending.error ?? "unknown error";
	if (refusals >= MAX_REFUSALS) return { stop: `${effect.key} was refused ${refusals} times: ${error}` };
	// No failure recorded: the watch died in the middle. Carry it out again at once.
	const until = tries === 0 ? now : lastTryAt + backoff(tries);
	return now >= until ? { do: effect } : { wait: { for: "retry", key: effect.key, until, error } };
}

const NOTE: Partial<Record<string, Note>> = { finished: "handoff", asked: "question", reviewed: "review" };

/** The oldest thing the issue has not been told yet. */
function unsaid(story: Story): Effect | null {
	for (const run of story.runs) {
		const note = run.end ? NOTE[run.end.how] : undefined;
		if (!note) continue;
		const effect = say(note, run.id);
		if (!story.done.has(effect.key)) return effect;
	}
	return null;
}

/**
 * What to do next for one story. Pure: the same facts and time always give the same answer. There is no
 * stored phase; each rule asks what is still missing between here and a merged PR, and the first one
 * that is missing something wins.
 */
export function decide(story: Story, now: Millis): Decision {
	const { pending, stop } = story;
	// A stopped story's own note may be refused as well. That must not stop it a second time.
	if (pending && !(stop && pending.refusals >= MAX_REFUSALS)) return again(pending, now);

	const run = lastRun(story);
	const end = run?.end ?? null;
	const running = run !== null && end === null;

	const home = story.seen.get(story.home)?.state.is;
	if (!running && (home === "merged" || home === "closed")) {
		const release: Effect = { key: "release:story", do: "release", scope: "story" };
		if (story.done.has(release.key)) return { over: home };
		// Refused until the story stopped: it rests until the dev says to go on.
		return stop && pending?.effect.key === release.key ? { wait: { for: "dev", reason: stop.reason } } : { do: release };
	}

	if (stop) {
		const note = say("stop", String(story.stops));
		return pending || story.done.has(note.key) ? { wait: { for: "dev", reason: stop.reason } } : { do: note };
	}

	const note = unsaid(story);
	if (note) return { do: note };

	if (!run) return start(story, "builder", { why: "first" });
	if (!end) return { wait: { for: "run", run: run.id } };

	// Nothing was done, and nothing is wrong with the work: it costs no retry, however long it takes.
	const early = end.how === "lost" && end.early === true;
	if (early) {
		const until = end.at + backoff(diedEarly(story));
		if (now < until) return { wait: { for: "agents", until, error: end.why } };
	}
	if (story.wanted) return start(story, "builder", story.wanted);

	switch (end.how) {
		case "lost":
			if (early) return start(story, run.role, run.cause, { retry: run.retry, resumes: run.resumes });
			// The dev has read why, or stopped it, and said to go on.
			if (story.resumedAt > end.at) return start(story, run.role, run.cause);
			// It knows what it did, and only has to say so. Asked once: after that a new one takes its place.
			if (isSilent(run) && !isSilent(story.runs.find(({ id }) => id === run.resumes))) return start(story, run.role, run.cause, { resumes: run.id });
			return retry(story, run.role, run.cause, `the ${run.role} was lost: ${end.why}`);
		case "asked":
			return run.answer === null ? { wait: { for: "answer", run: run.id } } : start(story, run.role, run.cause, { resumes: run.id });
		case "reviewed":
			return afterReview(story, end, now);
		case "finished":
			switch (end.outcome) {
				case "ready":
					return start(story, "reviewer", { why: "review" });
				case "ready-fast":
					return run.firstPass ? ship(story, end.revision, now) : start(story, "reviewer", { why: "review" });
				case "sliced":
					return start(story, "reviewer", { why: "review", slices: true });
				case "continue": {
					const used = counted(story).filter((r) => r.end?.how === "finished" && r.end.outcome === "continue").length;
					if (used <= story.limits.continues) return start(story, "builder", { why: "continue" });
					return { stop: `the builder handed over unfinished work ${used} times (limit ${story.limits.continues}); slice the spec` };
				}
				default:
					// The dev has read why and said to go on.
					if (story.resumedAt > end.at) return start(story, "builder", { why: "resumed" });
					return { stop: `the builder finished ${end.outcome}: ${end.summary}` };
			}
	}
}

/** Nothing is left but for people to merge: what has to be green is green, and nothing is in the way. */
export function onlyToMerge(story: Story, now: Millis): boolean {
	const next = decide(story, now);
	if (!("wait" in next) || next.wait.for !== "merge") return false;
	return story.repos.every(({ name, access, ci }) => {
		const state = story.seen.get(name)?.state;
		return access === "reads" || state?.is === "merged" || (state?.is === "open" && state.merge === "clean" && (!ci || state.ci === "green"));
	});
}

function afterReview(story: Story, review: Extract<Run["end"], { how: "reviewed" }>, now: Millis): Decision {
	const blocking = review.open.filter((finding) => finding.blocking);
	const built = story.runs.findLast((run) => run.end?.how === "finished")?.end;
	const sameWork = built?.how === "finished" && built.revision.content === review.revision.content;
	// What was reviewed is a plan, and no code yet.
	const slices = built?.how === "finished" && built.outcome === "sliced" ? { slices: true as const } : {};
	if (blocking.length === 0 && sameWork) return "slices" in slices ? start(story, "builder", { why: "slices" }) : ship(story, review.revision, now);

	const rounds = counted(story).flatMap((run) => (run.end?.how === "reviewed" ? [run.end.open] : []));
	const { sameFindingRounds, reviewRounds } = story.limits;
	const recent = rounds.slice(-sameFindingRounds);
	const stuck = blocking.find(({ id }) => recent.length === sameFindingRounds && recent.every((open) => open.some((f) => f.id === id && f.blocking)));
	if (stuck) return { stop: `finding ${stuck.id} is still open after ${plural(sameFindingRounds, "round")}` };
	if (rounds.length >= reviewRounds) return { stop: `review did not converge in ${plural(rounds.length, "round")}` };

	if (blocking.length === 0) return start(story, "reviewer", { why: "review", ...slices });
	return start(story, "builder", { why: "findings", ids: blocking.map((f) => f.id), ...slices });
}

/** The work is cleared at this revision: get it onto the forges, then watch it land. */
function ship(story: Story, revision: Revision, now: Millis): Decision {
	const open = story.repos.filter((repo) => repo.access === "changes" && !isMerged(story, repo.name));
	const headOf = (repo: RepoPlan): string => {
		const sha = revision.heads[repo.name];
		if (sha === undefined) throw new Error(`${story.id}: the revision has no head for ${repo.name}`);
		return sha;
	};
	// Every push comes before any PR, so no PR shows half of the work.
	for (const make of [push, propose]) {
		for (const repo of open) {
			const effect = make(repo.name, headOf(repo));
			if (!story.done.has(effect.key)) return { do: effect };
		}
	}
	return land(story, open, headOf, now);
}

function land(story: Story, open: readonly RepoPlan[], headOf: (repo: RepoPlan) => string, now: Millis): Decision {
	const repairs: Repair[] = [];
	const settling: RepoName[] = [];
	const turn = open.filter((repo) => repo.after.every((name) => isMerged(story, name)));

	for (const repo of open) {
		const seen = story.seen.get(repo.name);
		if (!seen) return { wait: { for: "forge", repo: repo.name, cause: "not looked at yet" } };
		const { state } = seen;
		if (state.is === "unreachable") return { wait: { for: "forge", repo: repo.name, cause: state.cause } };
		if (state.is === "closed") return { stop: `the ${repo.name} PR was closed without a merge` };
		if (state.is === "merged") continue;

		// Clocks start at the latest of these, so time spent unreachable is never held against the story.
		const head = headOf(repo);
		const since = Math.max(seen.at, story.done.get(`propose:${repo.name}:${head}`) ?? 0, story.resumedAt);
		const waited = now - since;
		const { silentMinutes, ciMinutes } = story.limits;

		if (state.head !== head) {
			// Right after a push the forge may still describe the old head. Much later, someone else pushed.
			if (waited > silentMinutes * MINUTE) return { stop: `the ${repo.name} PR is at ${state.head}, not at ${head} that Flywheel pushed, so someone else has pushed to it. Going on takes their commits in, and has the whole reviewed again` };
			settling.push(repo.name);
			continue;
		}
		if (state.merge === "conflict" || state.merge === "behind") {
			repairs.push({ repo: repo.name, blocker: state.merge, failing: state.failing });
			continue;
		}
		if (!repo.ci || state.ci === "green") continue;
		if (state.ci === "red") {
			repairs.push({ repo: repo.name, blocker: "checks", failing: state.failing });
			continue;
		}
		if (!turn.includes(repo) || story.done.has(ready(repo.name, head).key)) continue;
		if (state.ci === "none" && waited > silentMinutes * MINUTE) return { stop: `no CI showed up on the ${repo.name} PR in ${plural(silentMinutes, "minute")}; if this repo has none, set \`ci: false\` for it in the config` };
		if (waited > ciMinutes * MINUTE) return { stop: `CI on the ${repo.name} PR did not finish in ${plural(ciMinutes, "minute")}` };
		settling.push(repo.name);
	}

	// One run repairs everything that is blocked: each repair costs a retry, a review and a CI round.
	if (repairs.length > 0) {
		const what = repairs.map((r) => `${r.repo}: ${r.blocker}${r.failing.length > 0 ? ` (${r.failing.join(", ")})` : ""}`).join("; ");
		return retry(story, "builder", { why: "repair", repairs }, `cannot merge as it is: ${what}`);
	}
	if (settling.length > 0) return { wait: { for: "ci", repos: settling } };

	for (const repo of turn) {
		const effect = ready(repo.name, headOf(repo));
		if (!story.done.has(effect.key)) return { do: effect };
	}
	const release: Effect = { key: `release:workspace:${story.runs.length}`, do: "release", scope: "workspace" };
	if (!story.done.has(release.key)) return { do: release };
	return { wait: { for: "merge", repos: turn.map((repo) => repo.name) } };
}
