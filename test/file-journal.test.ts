import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Recorded } from "../src/kernel/fact.ts";
import { readAll } from "../src/kernel/tick.ts";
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

test("a broken story hides no other, neither from the code nor from `flywheel status`", async () => {
	const home = mkdtempSync(join(tmpdir(), "flywheel-status-"));
	const journal = fileJournal(join(home, "journal"));
	const limits = { retries: 1, continues: 1, reviewRounds: 1, sameFindingRounds: 1, ciMinutes: 1, silentMinutes: 1 };
	for (const n of [1, 3]) journal.append(`acme/app#${n}`, { type: "opened", story: `acme/app#${n}`, home: "home", repos: [], limits, at: 1 });
	writeFileSync(join(home, "journal", `${encodeURIComponent("acme/app#2")}.jsonl`), "half a line of nothing\n");
	const { stories, broken } = readAll(journal);
	expect(stories.map((story) => story.id)).toEqual(["acme/app#1", "acme/app#3"]);
	expect(broken).toMatchObject([{ id: "acme/app#2", why: expect.stringContaining(":1 is not JSON") }]);

	const cli = Bun.spawn([process.execPath, join(import.meta.dir, "../src/cli.ts"), "status"], { env: { ...process.env, FLYWHEEL_HOME: home }, stdout: "pipe", stderr: "pipe" });
	const text = await new Response(cli.stdout).text();
	expect(await cli.exited).toBe(0);
	for (const part of ["acme/app#1 ", "acme/app#3 ", "CANNOT BE READ", "acme/app#2\n"]) expect(text).toContain(part);
	rmSync(home, { recursive: true, force: true });
});
