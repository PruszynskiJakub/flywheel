import { describe, expect, test } from "bun:test";
import { parseMachine, parseRepo, rolesOf } from "../../src/intake/config.ts";
import type { Checked } from "../../src/intake/shape.ts";
import { checkSpec, storiesOf } from "../../src/intake/spec.ts";
import { SPEC } from "./fixture.ts";

const good = <T>(checked: Checked<T>): T => {
	if ("problems" in checked) throw new Error(checked.problems.join("\n"));
	return checked.ok;
};
const wrong = (checked: Checked<unknown>): string => ("problems" in checked ? checked.problems.join("\n") : "");

describe("the machine config", () => {
	test("one written for the MVP still works", () => {
		const config = good(parseMachine("cap: 4\nrunner: herdr\nbriefingMaxBytes: 1\nexecutors:\n  opus: { harness: claude, model: opus, thinking: high }\n  p: { harness: pi, model: x }\nrepos:\n  - slug: a/b\n    path: /x\nherdr: { bin: herdr, session: null }\nbins: { claude: claude, pi: pi, gh: gh, git: git }\n"));
		expect(config).toMatchObject({ cap: 4, pollSeconds: 30, repos: [{ slug: "a/b", path: "/x" }], executors: { opus: { model: "opus", effort: "high" }, p: null } });
	});
	test("everything wrong is said at once", () => {
		const said = wrong(parseMachine("cap: 0\ncolour: red\nexecutors: { a: { harness: codex } }\nrepos: [{ slug: ab, path: x }]"));
		for (const part of ["cap must be", '"colour"', "executors.a.harness", "executors.a.model", "owner/name", "absolute"]) expect(said).toContain(part);
		expect(wrong(parseMachine("a: [")).startsWith("it is not valid YAML")).toBe(true);
	});
});

describe("a repo's config", () => {
	test("needs only the roles", () => {
		const config = good(parseRepo("roles: { builder: opus, reviewer: [sonnet, opus] }\nweb: true"));
		expect(config).toMatchObject({ label: "flywheel", base: "main", roles: { builder: ["opus"], reviewer: ["sonnet", "opus"] }, ci: true, limits: { retries: 2 }, ports: { base: 3000, step: 10 } });
	});
	test("says what is wrong, and refuses a home with members", () => {
		const said = wrong(parseRepo("limits: { retries: -1, speed: 3 }\nci: maybe\nmembers: [{ name: api }]"));
		for (const part of ["roles.builder", "roles.reviewer", "limits.retries", '"speed"', "ci must be", "members"]) expect(said).toContain(part);
		expect(good(parseRepo("roles: { builder: a, reviewer: a }\nmembers: []\nlimits: { retries: 0 }")).limits.retries).toBe(0);
	});
	test("the reviewer is another executor when there is one", () => {
		const executor = (model: string) => ({ harness: "claude", model, effort: "low" }) as const;
		const models = (builder: string[], reviewer: string[]) => {
			const roles = good(rolesOf({ roles: { builder, reviewer } }, { executors: { a: executor("A"), b: executor("B"), pi: null } }));
			return `${roles.builder.model}${roles.reviewer.model}`;
		};
		expect(models(["a"], ["a", "b"])).toBe("AB");
		expect(models(["pi", "nope", "b"], ["b"])).toBe("BB");
		expect(wrong(rolesOf({ roles: { builder: ["pi"], reviewer: ["b"] } }, { executors: { pi: null, b: executor("B") } }))).toContain("for the builder (pi)");
	});
});

describe("the spec check", () => {
	test("a good one gives its stories", () => {
		expect(good(checkSpec(SPEC))).toEqual([{ number: 1, text: "As a user I can log in." }]);
	});
	test("says everything that is missing", () => {
		const said = wrong(checkSpec("# X\n\n## User Stories\n\n1. a\n3. b\n\n## Testing Decisions\n\nUnit tests.\n\n## Open unknowns\n\n- Which colour?\n"));
		for (const part of ["`## Solution` is missing", "found 1, 3", "seam", "`Open unknowns` must be empty"]) expect(said).toContain(part);
	});
	test("empty unknowns come in many forms; a heading in a code block is no section", () => {
		for (const none of ["", "None.", "- n/a", "<!-- nothing\nyet -->", "-"]) expect(wrong(checkSpec(SPEC.replace("None.", none)))).toBe("");
		expect(wrong(checkSpec(SPEC.replace("## Solution", "```\n## Solution\n```")))).toContain("`## Solution` is missing");
	});
	test("stories join their lines, and a list inside one is not a story", () => {
		expect(storiesOf("1. As a user\n   I log in\n    1. first\n\nText.\n2) Next")).toEqual([
			{ number: 1, text: "As a user I log in 1. first" },
			{ number: 2, text: "Next" },
		]);
	});
});
