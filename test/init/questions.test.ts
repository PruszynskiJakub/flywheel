import { describe, expect, test } from "bun:test";
import { answersFor, type Asker, confirm, type Flags, type Known, Left } from "../../src/init/questions.ts";

const KNOWN: Known = { slug: "acme/app", base: "main", isPublic: false, hasWorkflow: true, suggested: ["npm ci", "npm run test"], executors: ["a", "b", "c"] };

/** A dev who types these lines, and then leaves. */
function dev(...lines: string[]) {
	const heard: string[] = [];
	const asker: Asker = {
		async ask(question) {
			heard.push(question);
			return lines.shift() ?? null;
		},
		say: (text) => void heard.push(text),
	};
	return { asker, lines, heard: () => heard.join("\n") };
}
async function answer(known: Partial<Known>, lines: readonly string[], flags: Flags = {}) {
	const it = dev(...lines);
	const answers = await answersFor({ ...KNOWN, ...known }, flags, it.asker, it.asker.say);
	expect(it.lines).toEqual([]);
	return { answers, heard: it.heard() };
}
const left = async (known: Partial<Known>, lines: readonly string[]) => {
	const it = dev(...lines);
	await expect(answersFor({ ...KNOWN, ...known }, {}, it.asker, it.asker.say)).rejects.toBeInstanceOf(Left);
};

describe("with a terminal", () => {
	test("Enter takes each suggestion", async () => {
		const { answers, heard } = await answer({ hasWorkflow: false }, ["", "", "", ""]);
		expect(answers).toEqual({ base: "main", roles: { builder: ["a", "b", "c"], reviewer: ["c", "b", "a"] }, checks: ["npm ci", "npm run test"], ci: false, public: false });
		const order = ["Checks:", "Builder:", "Reviewer:", "CI:"].map((what) => heard.indexOf(what));
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(order).not.toContain(-1);
	});
	test("other answers", async () => {
		const { answers } = await answer({ isPublic: true, hasWorkflow: false }, ["y", " make ", "make test", "", "b", "c, a,", "yes"]);
		expect(answers).toEqual({ base: "main", roles: { builder: ["b"], reviewer: ["c", "a"] }, checks: ["make", "make test"], ci: true, public: true });
	});
	test("a public repo is asked about first, and only a yes will do", async () => {
		const { heard } = await answer({ isPublic: true }, ["maybe", "Y", "", "", ""]);
		expect(heard.indexOf("strangers can write to the agents")).toBeLessThan(heard.indexOf("Checks:"));
		expect(heard).toContain("Please answer y or n.");
		for (const no of ["", "n", "no"]) await left({ isPublic: true }, [no]);
	});
	test("no checks need a second yes, however they are said", async () => {
		expect((await answer({}, ["none", "y", "", ""])).answers.checks).toEqual([]);
		expect((await answer({ suggested: [] }, ["", "y", "", ""])).answers.checks).toEqual([]);
		// Enter is no yes: the checks are asked for again.
		expect((await answer({}, ["none", "", "", "", ""])).answers.checks).toEqual(KNOWN.suggested);
		expect((await answer({ suggested: [] }, ["", "n", "make", "", "", ""])).answers.checks).toEqual(["make"]);
	});
	test("an unknown executor is said and asked again", async () => {
		const { answers, heard } = await answer({}, ["", "x, a", "a", ""]);
		expect(answers.roles.builder).toEqual(["a"]);
		expect(heard).toContain("no executor `x`. It has: a, b, c.");
	});
	test("one executor leaves nothing to ask", async () => {
		const { answers, heard } = await answer({ executors: ["a"] }, [""]);
		expect(answers.roles).toEqual({ builder: ["a"], reviewer: ["a"] });
		expect(heard).toContain("the same model will build and review");
	});
	test("a flag leaves its question out", async () => {
		const { answers } = await answer({ isPublic: true, hasWorkflow: false }, [], { public: true, checks: [], builder: ["b"], reviewer: ["a"], ci: true });
		expect(answers).toEqual({ base: "main", roles: { builder: ["b"], reviewer: ["a"] }, checks: [], ci: true, public: true });
		expect((await answer({}, [""], { checks: ["x"], builder: ["b"] })).answers.roles).toEqual({ builder: ["b"], reviewer: ["c", "b", "a"] });
		expect((await answer({}, ["", "", ""], { ci: false })).answers.ci).toBe(false);
	});
	test("the end of the input at any question leaves", async () => {
		const all = ["y", "make", "", "", "", ""];
		for (let n = 0; n < all.length; n++) await left({ isPublic: true, hasWorkflow: false }, all.slice(0, n));
		await left({}, ["none"]);
	});
	test("the preview is confirmed by Enter, and by nothing else than a yes", async () => {
		for (const yes of ["", "y", "YES"]) await confirm(dev(yes).asker);
		for (const lines of [["n"], ["what", "no"], []]) await expect(confirm(dev(...lines).asker)).rejects.toBeInstanceOf(Left);
	});
});

describe("without a terminal", () => {
	const alone = (known: Partial<Known>, flags: Flags = {}) => answersFor({ ...KNOWN, ...known }, flags, null, () => {});
	test("the suggestions are used", async () => {
		expect(await alone({ hasWorkflow: false })).toEqual({ base: "main", roles: { builder: ["a", "b", "c"], reviewer: ["c", "b", "a"] }, checks: ["npm ci", "npm run test"], ci: false, public: false });
	});
	test("what only the dev may choose is named, all at once", async () => {
		await expect(alone({ isPublic: true })).rejects.toThrow("`--public`");
		await expect(alone({ suggested: [] })).rejects.toThrow("`--no-checks`");
		await expect(alone({ isPublic: true, suggested: [] })).rejects.toThrow(/`--public`[\s\S]*`--check "<command>"`/);
		expect(await alone({ isPublic: true, suggested: [] }, { public: true, checks: [] })).toMatchObject({ public: true, checks: [] });
	});
});
