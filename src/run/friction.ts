/** What agents say cost them time. The notes outlive the rest of a run's folder: whether one comes back shows only over months. */
import { existsSync, readdirSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { StoryId } from "../kernel/fact.ts";
import type { Run, Story } from "../kernel/story.ts";
import { RUN } from "./context.ts";
import { runDirOf, runsOf } from "./runs.ts";

export interface FrictionNote {
	readonly story: StoryId;
	readonly run: Run;
	readonly note: string;
}

export function notesOf(home: string, story: Story): FrictionNote[] {
	return story.runs.flatMap((run) => {
		const file = join(runDirOf(home, story.id, run.id), RUN.friction);
		if (!existsSync(file)) return [];
		return readFileSync(file, "utf8")
			.split("\n")
			.flatMap((line): FrictionNote[] => {
				try {
					const { note } = JSON.parse(line) as { note?: unknown };
					return typeof note === "string" ? [{ story: story.id, run, note }] : [];
				} catch {
					// Empty, or cut off when the machine went down.
					return [];
				}
			});
	});
}

/** Deletes what a story's runs left, all but their notes. */
export function dropRuns(home: string, story: StoryId): void {
	const dir = runsOf(home, story);
	if (!existsSync(dir)) return;
	for (const run of readdirSync(dir)) {
		const at = join(dir, run);
		if (!existsSync(join(at, RUN.friction))) rmSync(at, { recursive: true, force: true });
		else for (const name of readdirSync(at)) if (name !== RUN.friction) rmSync(join(at, name), { recursive: true, force: true });
	}
	if (readdirSync(dir).length === 0) rmdirSync(dir);
}
