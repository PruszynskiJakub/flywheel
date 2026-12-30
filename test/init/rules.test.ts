import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseMachine, parseRepo } from "../../src/intake/config.ts";
import { checkSpec } from "../../src/intake/spec.ts";
import { addressOf, slugOf } from "../../src/init/look.ts";
import { addRepo, type Answers, diffText, newMachine, setupBody, setupText, suggestChecks, suggestRoles } from "../../src/init/rules.ts";

describe("the suggested checks", () => {
	const scripts = (...names: string[]) => JSON.stringify({ scripts: Object.fromEntries(names.map((name) => [name, `run ${name}`])) });
	test.each([
		["bun.lock", "bun install --frozen-lockfile", "bun run test"],
		["bun.lockb", "bun install --frozen-lockfile", "bun run test"],
		["pnpm-lock.yaml", "pnpm install --frozen-lockfile", "pnpm run test"],
		["yarn.lock", "yarn install", "yarn run test"],
		["package-lock.json", "npm ci", "npm run test"],
		["README.md", "npm install", "npm run test"],
	])("with %s", (lockfile, install, run) => {
		expect(suggestChecks(scripts("test"), ["package.json", lockfile])).toEqual([install, run]);
	});
	test("the scripts that check something, and `check` alone in place of them", () => {
		expect(suggestChecks(scripts("test", "dev", "lint", "typecheck"), ["bun.lock"])).toEqual(["bun install --frozen-lockfile", "bun run typecheck", "bun run lint", "bun run test"]);
		expect(suggestChecks(scripts("test", "check", "lint"), ["bun.lock"])).toEqual(["bun install --frozen-lockfile", "bun run check"]);
	});
	test("nothing without a script for it, or with the one that `npm init` writes", () => {
		for (const text of [null, "{}", "no json", "[]", '{"scripts":[]}', '{"scripts":{"test":7}}', scripts("dev"), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } })]) expect(suggestChecks(text, [])).toEqual([]);
	});
});

test("the suggested roles: all executors for the builder, and the same reversed for the reviewer", () => {
	expect(suggestRoles(["a"])).toEqual({ builder: ["a"], reviewer: ["a"] });
	expect(suggestRoles(["a", "b"])).toEqual({ builder: ["a", "b"], reviewer: ["b", "a"] });
	expect(suggestRoles(["a", "b", "c"])).toEqual({ builder: ["a", "b", "c"], reviewer: ["c", "b", "a"] });
});

describe("the setup file", () => {
	const answers: Answers = { base: "main", roles: { builder: ["opus", "sonnet"], reviewer: ["sonnet", "opus"] }, checks: ["bun install --frozen-lockfile", "bun run check"], ci: true, public: true };
	test("is as short as it can be", () => {
		expect(setupText(answers)).toBe(`# How Flywheel works in this repo. It is read from the default branch.
roles:
  builder: [opus, sonnet]
  reviewer: [sonnet, opus]
checks: ["bun install --frozen-lockfile", "bun run check"]
public: true
`);
	});
	test("says the same when it is read, whatever the answers", () => {
		for (const base of ["main", "trunk", "release/1.0", "1.0", "no", 'a"b'])
			for (const checks of [[], ["npm test"], ['test "a b" = \'a b\' # not a comment', "a: b, [c] \\ ł 🙂"]])
				for (const ci of [true, false])
					for (const open of [true, false]) {
						const text = setupText({ ...answers, base, checks, ci, public: open });
						expect(parseRepo(text)).toMatchObject({ ok: { base, checks, ci, public: open, roles: answers.roles, label: "flywheel" } });
						expect([/^base:/m.test(text), /^ci:/m.test(text), /^public:/m.test(text), /^label:/m.test(text)]).toEqual([base !== "main", !ci, open, false]);
					}
	});
	test("names of executors that YAML would take for something else", () => {
		const roles = { builder: ["on", "4.5", "a b"], reviewer: ["null"] };
		expect(parseRepo(setupText({ ...answers, roles }))).toMatchObject({ ok: { roles } });
	});
	test("the PR says what it holds, and links to guides that are there", () => {
		const parsed = parseRepo(setupText({ ...answers, base: "trunk", checks: ["echo `date`"], ci: false }));
		if ("problems" in parsed) throw new Error("not read");
		const body = setupBody(parsed.ok);
		for (const part of ["once this PR is merged", "`opus`, then `sonnet`", "`` echo `date` ``", "does not wait for CI", "`trunk`", "is public", "spec/<issue>-<slug>", "Put the label `flywheel`", "`members`"]) expect(body).toContain(part);
		const links = [...body.matchAll(/\(https:\/\/github\.com\/PruszynskiJakub\/flywheel\/blob\/main\/([^)]+)\)/g)].map(([, file]) => file as string);
		expect(links.length).toBeGreaterThan(3);
		for (const file of links) expect(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")).not.toBe("");
	});
});

describe("one more repo in config.yaml", () => {
	const entry = { slug: "acme/app", path: "/code/app" };
	const line = "- { slug: acme/app, path: /code/app }";
	const executors = "# mine\nexecutors:\n  opus: { model: opus } # the good one\n";
	const old = "{ slug: a/b, path: /x }";
	test.each([
		["no repos", executors, `${executors}repos:\n  ${line}\n`],
		["no newline at the end", "cap: 2", `cap: 2\nrepos:\n  ${line}\n`],
		["an empty list", `repos: [] # none yet\n${executors}`, `repos: # none yet\n  ${line}\n${executors}`],
		["an empty list at the very end", "cap: 2\nrepos: [ ]", `cap: 2\nrepos:\n  ${line}\n`],
		["nothing after it", `repos:\n\n${executors}`, `repos:\n  ${line}\n\n${executors}`],
		["only a remark after it", "repos: # here\n  # - like this\n# other\ncap: 2\n", `repos: # here\n  # - like this\n  ${line}\n# other\ncap: 2\n`],
		["a list", `${executors}repos:\n  - ${old}\n`, `${executors}repos:\n  - ${old}\n  ${line}\n`],
		["a list without an end of line", `repos:\n  - ${old}`, `repos:\n  - ${old}\n  ${line}\n`],
		["a list that is not indented", `repos:\n- ${old}\ncap: 2\n`, `repos:\n- ${old}\n${line}\ncap: 2\n`],
		["a list that is indented a lot", `repos:\n        - ${old}\n`, `repos:\n        - ${old}\n        ${line}\n`],
		["entries of several lines", `repos:\n  # first\n  - slug: a/b\n    # where\n    path: /x\n\n  # last\n\n# the rest\ncap: 2\n`, `repos:\n  # first\n  - slug: a/b\n    # where\n    path: /x\n  ${line}\n\n  # last\n\n# the rest\ncap: 2\n`],
		["Windows line ends", `cap: 2\r\nrepos:\r\n  - ${old}\r\n# end\r\n`, `cap: 2\r\nrepos:\r\n  - ${old}\r\n  ${line}\r\n# end\r\n`],
		["Windows line ends and no repos", "cap: 2\r\n", `cap: 2\r\nrepos:\r\n  ${line}\r\n`],
	])("%s", (_, before, after) => {
		expect(addRepo(before, entry)).toBe(after);
		expect(parseMachine(after)).toMatchObject({ ok: { repos: expect.arrayContaining([entry]) } });
	});
	test("a path that needs quotes", () => {
		for (const path of ["/code/a & b", "/code/it's, {here}", '/code/"q" # x', "/kód/ł: y"]) {
			const next = addRepo(`repos:\n  - ${old}\n`, { slug: "acme/app", path }) ?? "";
			expect(parseMachine(next)).toMatchObject({ ok: { repos: [{ slug: "a/b", path: "/x" }, { slug: "acme/app", path }] } });
			expect(parseMachine(newMachine({ slug: "acme/app", path }))).toMatchObject({ ok: { repos: [{ slug: "acme/app", path }] } });
		}
	});
	test.each([
		["entries in one line", `repos: [${old}]\n`],
		["entries in several lines of brackets", `repos: [\n  ${old}\n]\n`],
		["the whole file in brackets", "{ cap: 2 }\n"],
		["the whole file in brackets, with repos", "{ cap: 2, repos: [] }\n"],
		["a key in quotes", '"repos": []\n'],
		["an alias", "repos: &r\n  - { slug: a/b, path: /x }\n"],
		["null written out", "repos: null\n"],
		["an entry on the line after its dash", "repos:\n  -\n    slug: a/b\n    path: /x\n"],
		["a document that has ended", "cap: 2\n...\n"],
		["a repo that is there", "repos:\n  - { slug: acme/app, path: /y }\n"],
		["no YAML", "a: [\n"],
	])("is not added to %s", (_, before) => {
		expect(addRepo(before, entry)).toBeNull();
	});
	test("is shown as a diff", () => {
		const before = `one: 1\ntwo: 2\nthree: 3\nfour: 4\nrepos: []\nfive: 5\n`;
		expect(diffText(before, before.replace("repos: []", "repos:\n  - x"))).toBe("  two: 2\n  three: 3\n  four: 4\n- repos: []\n+ repos:\n+   - x\n  five: 5");
	});
});

describe("the address of origin", () => {
	test("names the repo, whichever way it is written", () => {
		for (const origin of ["git@github.com:acme/app.git", "https://github.com/acme/app", "https://me:secret@GitHub.com/acme/app.git", "ssh://git@github.com/acme/app.git/", "ssh://git@github.com:22/acme/app", "git@work:acme/app", "work:acme/app.git", "ssh://work/acme/app"]) expect(slugOf(origin)).toBe("acme/app");
	});
	test("anything else is told, and a password in it is not repeated", () => {
		for (const origin of ["git@gitlab.com:acme/app.git", "https://me:secret@git.acme.test/acme/app", "ssh://git@github.com.evil.test/acme/app", "/some/acme/app", "../acme/app", "file:///code/acme/app", "git@github.com:app.git", "https://github.com/acme/app/tree"]) {
			expect(() => slugOf(origin)).toThrow("A home has to be on GitHub");
			expect(() => slugOf(origin)).not.toThrow("secret");
		}
		expect(addressOf("/x")).toBeNull();
	});
});

test("the examples in the guide to configuration can be read, and the short one is what `init` writes", () => {
	const guide = readFileSync(new URL("../../docs/configuration.md", import.meta.url), "utf8");
	const examples = [...guide.matchAll(/^```yaml\n([\s\S]*?)^```$/gm)].map(([, text]) => text as string);
	const [setups, others] = [examples.filter((text) => /^roles:/m.test(text)), examples.filter((text) => /^(executors|repos):/m.test(text))];
	expect([setups.length, others.length]).toEqual([2, 2]);
	for (const text of setups) expect(parseRepo(text)).toHaveProperty("ok");
	for (const text of others) expect(parseMachine(text)).toHaveProperty("ok");
	expect(setups).toContain(setupText({ base: "main", roles: suggestRoles(["strong", "fast"]), checks: ["bun install --frozen-lockfile", "bun run check"], ci: true, public: false }));
});

test("the spec that the guide gives to copy passes the check", () => {
	const guide = readFileSync(new URL("../../docs/spec.md", import.meta.url), "utf8");
	const template = /^````markdown\n([\s\S]*?)^````$/m.exec(guide)?.[1] ?? "";
	expect(checkSpec(template)).toMatchObject({ ok: { stories: [{ number: 1 }, { number: 2 }] } });
});
