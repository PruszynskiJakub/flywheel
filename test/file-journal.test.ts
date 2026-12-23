import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Recorded } from "../src/kernel/fact.ts";
import { fileJournal } from "../src/store/file-journal.ts";

const ID = "acme/app#42";
const stopped = (reason: string): Recorded => ({ type: "stopped", reason, at: 1 });
let dir: string;
const file = () => join(dir, `${encodeURIComponent(ID)}.jsonl`);
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "flywheel-journal-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("keeps facts in order, by story", () => {
	const journal = fileJournal(dir);
	expect(journal.read(ID)).toEqual([]);
	journal.append(ID, stopped("zażółć"));
	journal.append(ID, stopped("two"));
	expect(fileJournal(dir).stories()).toEqual([ID]);
	expect(fileJournal(dir).read(ID)).toEqual([stopped("zażółć"), stopped("two")]);
});

test("a line the machine died in is dropped, and the next one is written over it", () => {
	const journal = fileJournal(dir);
	journal.append(ID, stopped("ż"));
	appendFileSync(file(), '{"type":"stopped","reason":"a long torn li');
	expect(journal.read(ID)).toEqual([stopped("ż")]);
	journal.append(ID, stopped("two"));
	expect(journal.read(ID)).toEqual([stopped("ż"), stopped("two")]);
	expect(readFileSync(file(), "utf8")).not.toContain("torn");
});

test("a broken line in the middle is an error, never a guess", () => {
	writeFileSync(file(), `{"type":\n${JSON.stringify(stopped("one"))}\n`);
	expect(() => fileJournal(dir).read(ID)).toThrow(":1 is not JSON");
});
