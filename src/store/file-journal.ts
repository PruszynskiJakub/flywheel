import { closeSync, existsSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { Recorded, StoryId } from "../kernel/fact.ts";
import type { Journal } from "../kernel/tick.ts";

const EXT = ".jsonl";

/** Bytes up to and including the last newline. What follows is a write the machine died in. */
const wholeLines = (bytes: Buffer): Buffer => bytes.subarray(0, bytes.lastIndexOf(0x0a) + 1);

/** One JSON Lines file per story: `<dir>/<story id, URL-encoded>.jsonl`. */
export function fileJournal(dir: string): Journal {
	mkdirSync(dir, { recursive: true });
	const pathOf = (story: StoryId): string => join(dir, `${encodeURIComponent(story)}${EXT}`);
	return {
		stories: () =>
			readdirSync(dir)
				.filter((name) => name.endsWith(EXT))
				.map((name) => decodeURIComponent(name.slice(0, -EXT.length)))
				.sort(),
		read(story) {
			const path = pathOf(story);
			if (!existsSync(path)) return [];
			const lines = wholeLines(readFileSync(path)).toString("utf8").split("\n").slice(0, -1);
			return lines.map((line, i) => {
				try {
					return JSON.parse(line) as Recorded;
				} catch {
					// Half a history would lead to wrong decisions, so a person has to look.
					throw new Error(`${path}:${i + 1} is not JSON`);
				}
			});
		},
		append(story, fact) {
			const path = pathOf(story);
			const whole = existsSync(path) ? wholeLines(readFileSync(path)).length : 0;
			const fd = openSync(path, existsSync(path) ? "r+" : "wx");
			try {
				ftruncateSync(fd, whole);
				const line = Buffer.from(`${JSON.stringify(fact)}\n`);
				for (let at = 0; at < line.length; ) at += writeSync(fd, line, at, line.length - at, whole + at);
				fsyncSync(fd);
			} finally {
				closeSync(fd);
			}
		},
	};
}
