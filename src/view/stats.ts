/** How the work goes, per project. Reads the journals, writes nothing. */
import { isOver, repoOfStory } from "../intake/intake.ts";
import type { Millis, Recorded, StoryId } from "../kernel/fact.ts";
import { fold, isMerged } from "../kernel/story.ts";
import type { FrictionNote } from "../run/friction.ts";
import { ago } from "./status.ts";

/** Fewer say nothing about a change to Flywheel. */
const ENOUGH = 10;

export interface Outcome {
	readonly id: StoryId;
	readonly is: "merged" | "closed" | "open";
	/** From when it was taken until its first PR was marked ready. Null: that has not happened. */
	readonly toPr: Millis | null;
	/** It came to a PR with no question and no stop. Null: it is still on its way, and may. */
	readonly handsOff: boolean | null;
	/** Of the work, before the PR was ready. */
	readonly rounds: number;
	readonly questions: number;
	readonly stops: number;
}

export function outcomeOf(facts: readonly Recorded[], now: Millis): Outcome {
	const story = fold(facts);
	// All that are not waiting for another to merge are marked in one go, so the first says that the work is there.
	const ready = facts.findIndex((fact) => fact.type === "done" && fact.key.startsWith("ready:"));
	const before = fold(ready < 0 ? facts : facts.slice(0, ready));
	const needed = before.stops > 0 || before.runs.some((run) => run.end?.how === "asked");
	return {
		id: story.id,
		is: !isOver(story, now) ? "open" : isMerged(story, story.home) ? "merged" : "closed",
		toPr: ready < 0 ? null : (facts[ready] as Recorded).at - story.openedAt,
		handsOff: needed ? false : ready < 0 ? null : true,
		rounds: before.runs.filter((run) => run.end?.how === "reviewed" && !(run.cause.why === "review" && run.cause.slices)).length,
		questions: story.runs.filter((run) => run.end?.how === "asked").length,
		stops: story.stops,
	};
}

const middle = (sorted: readonly number[]): number => {
	const at = sorted.length >> 1;
	return sorted.length % 2 ? (sorted[at] as number) : ((sorted[at - 1] as number) + (sorted[at] as number)) / 2;
};
const count = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

function byProject<T>(all: readonly T[], idOf: (one: T) => StoryId): [string, T[]][] {
	const found = new Map<string, T[]>();
	for (const one of all) {
		const slug = repoOfStory(idOf(one));
		found.set(slug, [...(found.get(slug) ?? []), one]);
	}
	return [...found].sort(([a], [b]) => a.localeCompare(b));
}

export function statsText(outcomes: readonly Outcome[], notes: readonly FrictionNote[]): string {
	if (outcomes.length === 0) return "No stories yet, so there is nothing to count.";
	const parts = byProject(outcomes, ({ id }) => id).map(([slug, all]) => {
		const sum = (of: (one: Outcome) => number): number => all.reduce((total, one) => total + of(one), 0);
		const known = all.filter(({ handsOff }) => handsOff !== null);
		const there = all.filter(({ toPr }) => toPr !== null);
		const reviewed = there.filter(({ rounds }) => rounds > 0);
		const times = there.map(({ toPr }) => toPr as Millis).sort((a, b) => a - b);
		const theirs = notes.filter(({ story }) => repoOfStory(story) === slug).length;
		const lines: [string, string][] = [
			["stories", `${all.length} taken: ${(["merged", "closed", "open"] as const).map((is) => `${all.filter((one) => one.is === is).length} ${is}`).join(", ")}`],
			["hands-off", known.length === 0 ? "none has come to a PR yet" : `${known.filter(({ handsOff }) => handsOff).length} of ${known.length} came to a PR with no question and no stop`],
			["asked you", count(sum(({ questions }) => questions), "time")],
			["stopped", count(sum(({ stops }) => stops), "time")],
			["review rounds", `${reviewed.length === 0 ? "none" : `${(reviewed.reduce((total, { rounds }) => total + rounds, 0) / reviewed.length).toFixed(1)} on average, over ${count(reviewed.length, "story", "stories")}`}${there.length > reviewed.length ? `; ${there.length - reviewed.length} came to a PR without a review` : ""}`],
			["time to a PR", times.length === 0 ? "none has come to one yet" : times.length === 1 ? ago(times[0] as Millis) : `${ago(middle(times))} in the middle, from ${ago(times[0] as Millis)} to ${ago(times.at(-1) as Millis)}`],
			["friction", theirs === 0 ? "no notes" : `${count(theirs, "note")}, see \`flywheel friction ${slug}\``],
		];
		return [slug, ...lines.map(([name, text]) => `    ${name.padEnd(15)}${text}`), ...(all.length < ENOUGH ? [`    Fewer than ${ENOUGH} stories: too few to tell whether a change helped.`] : [])].join("\n");
	});
	return parts.join("\n\n");
}

/** Every note, the newest first. */
export function frictionText(notes: readonly FrictionNote[]): string {
	if (notes.length === 0) return "No friction notes.";
	return byProject(notes, ({ story }) => story)
		.map(([slug, all]) => {
			const sorted = all.toSorted((a, b) => b.run.startedAt - a.run.startedAt);
			return [slug, ...sorted.map(({ story, run, note }) => `  ${new Date(run.startedAt).toISOString().slice(0, 10)}  ${story.slice(slug.length)}  ${run.id}\n      ${note.trim().replace(/\s+/g, " ")}`)].join("\n");
		})
		.join("\n\n");
}
