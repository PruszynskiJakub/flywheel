import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { loadMachine, type Member, originFor, parseMachine, parseRepo, rolesOf } from "../../src/intake/config.ts";
import type { Checked } from "../../src/intake/shape.ts";
import { checkSpec, plansOf, storiesOf } from "../../src/intake/spec.ts";
import { SPEC } from "./fixture.ts";

const good = <T>(checked: Checked<T>): T => {
	if ("problems" in checked) throw new Error(checked.problems.join("\n"));
	return checked.ok;
};
const wrong = (checked: Checked<unknown>): string => ("problems" in checked ? checked.problems.join("\n") : "");

describe("the machine config", () => {
	test("one written for the MVP still works", () => {
		const config = good(parseMachine("cap: 4\nrunner: herdr\nbriefingMaxBytes: 1\nexecutors:\n  opus: { harness: claude, model: opus, thinking: high }\n  p: { harness: pi, model: x }\nrepos:\n  - slug: a/b\n    path: /x\nherdr: { bin: herdr, session: null }\nbins: { claude: claude, pi: pi, gh: gh, git: git }\n"));
		expect(config).toMatchObject({ cap: 4, pollSeconds: 30, repos: [{ slug: "a/b", path: "/x" }], executors: { opus: { harness: "claude", model: "opus", effort: "high", bin: "claude" }, p: { harness: "pi", model: "x", effort: "medium", bin: "pi" } } });
	});
	test("agents run without the dev's own settings, unless the machine says otherwise", () => {
		const of = (text: string) => good(parseMachine(`${text}executors: { a: { model: m } }`)).executors.a?.personal;
		expect([of(""), of("personal: true\n")]).toEqual([false, true]);
		expect(good(parseMachine("minFreePercent: 0")).minFreePercent).toBe(0);
		expect([good(parseMachine("")).busyPercent, good(parseMachine("busyPercent: 100")).busyPercent]).toEqual([80, 100]);
	});
	test("skills come from folders, each one or many, and those for people are left out", () => {
		expect(good(parseMachine("skills: [~/s/a, /s/b/]")).skills).toEqual([`${homedir()}/s/a`, "/s/b"]);
		const dir = mkdtempSync(join(tmpdir(), "flywheel-config-"));
		try {
			for (const [name, more] of [["all/jobs", ""], ["all/manual", "disable-model-invocation: true\n"], ["all/review", ""], ["more/jobs", ""]] as const) {
				mkdirSync(join(dir, name), { recursive: true });
				writeFileSync(join(dir, name, "SKILL.md"), `---\nname: x\n${more}---\ntext\n`);
			}
			writeFileSync(join(dir, "all/README.md"), "not a skill");
			const load = (...names: string[]) => {
				writeFileSync(join(dir, "config.yaml"), `skills: [${names.map((name) => join(dir, name)).join(", ")}]`);
				return loadMachine(dir);
			};
			const both = [join(dir, "all/jobs"), join(dir, "all/review")];
			expect(good(load("all")).skills).toEqual(both);
			expect(good(load("all", "all/jobs")).skills).toEqual(both);
			expect(wrong(load("gone", "all", "more"))).toMatch(/no skill in .*gone[^]*two are called jobs/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
	test("a command that tells the dev", () => {
		expect(good(parseMachine("notify: say \"$FLYWHEEL_TEXT\"")).notify).toBe('say "$FLYWHEEL_TEXT"');
		expect(good(parseMachine("cap: 1")).notify).toBeNull();
		expect(wrong(parseMachine("notify: [a]"))).toContain("notify must be a text");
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
	test("says what is wrong", () => {
		const said = wrong(parseRepo("limits: { retries: -1, speed: 3 }\nci: maybe\nmembers: [{ name: home, repo: x }, { name: a, repo: b/c, reference: 1 }, { name: a, repo: B/C }]"));
		for (const part of ["roles.builder", "roles.reviewer", "limits.retries", '"speed"', "ci must be", "members[0].name must", "members[0].repo must", "members[1].reference must", "same name twice", "same repo twice"]) expect(said).toContain(part);
		expect(good(parseRepo("roles: { builder: a, reviewer: a }\nmembers: []\nlimits: { retries: 0 }")).limits.retries).toBe(0);
	});
	test("members, as written for the MVP", () => {
		const { members } = good(parseRepo("roles: { builder: a, reviewer: a }\nmembers:\n  - { name: app, repo: a/app, web: true, checks: [x] }\n  - { name: guide, repo: a/guide, reference: true, remote: /x }"));
		expect(members).toEqual([
			{ name: "app", slug: "a/app", gitlab: null, origin: null, base: "main", reference: false, checks: ["x"], ci: true },
			{ name: "guide", slug: "a/guide", gitlab: null, origin: "/x", base: "main", reference: true, checks: [], ci: true },
		]);
	});
	test("a member on a GitLab, in as many groups as it likes", () => {
		const parsed = (member: string) => parseRepo(`roles: { builder: a, reviewer: a }\nmembers: [${member}]`);
		expect(good(parsed("{ name: app, repo: a/b/app, gitlab: git.acme.test }")).members[0]).toMatchObject({ slug: "a/b/app", gitlab: "git.acme.test", origin: "git@git.acme.test:a/b/app.git" });
		expect(good(parsed("{ name: app, repo: a/app, gitlab: git.acme.test, remote: work:a/app }, { name: other, repo: a/app }")).members.map((m) => m.origin)).toEqual(["work:a/app", null]);
		expect(wrong(parsed("{ name: app, repo: a/b/app }"))).toContain("repo must look like owner/name");
		expect(wrong(parsed('{ name: app, repo: a/app, gitlab: "https://git.acme.test" }'))).toContain("gitlab must be a host name");
	});
	test("a home with members waits for no CI unless it says so", () => {
		const ci = (more: string) => good(parseRepo(`roles: { builder: a, reviewer: a }\n${more}`)).ci;
		const members = "members: [{ name: app, repo: a/app }]";
		expect([ci(""), ci("ci: false"), ci(members), ci(`${members}\nci: true`)]).toEqual([true, false, false, true]);
	});
	test("a member lives where the home lives", () => {
		expect(originFor("git@github.com:Me/home.git", "me/home", "a/b")).toBe("git@github.com:a/b.git");
		expect(originFor("ssh://git@work/me/home", "me/home", "a/b")).toBe("ssh://git@work/a/b");
		expect(originFor("https://github.com/me/home/", "me/home", "a/b")).toBe("https://github.com/a/b/");
		for (const odd of ["/some/folder", "git@github.com:notme/home.git", "git@github.com:me/home-two.git"]) expect(originFor(odd, "me/home", "a/b")).toBeNull();
	});
	test("the reviewer is another executor when there is one", () => {
		const executor = (model: string) => ({ harness: "claude", model, effort: "low" }) as const;
		const models = (builder: string[], reviewer: string[]) => {
			const roles = good(rolesOf({ roles: { builder, reviewer } }, { executors: { a: executor("A"), b: executor("B") } }));
			return `${roles.builder.model}${roles.reviewer.model}`;
		};
		expect(models(["a"], ["a", "b"])).toBe("AB");
		expect(models(["nope", "b"], ["b"])).toBe("BB");
		expect(wrong(rolesOf({ roles: { builder: ["nope"], reviewer: ["b"] } }, { executors: { b: executor("B") } }))).toContain("for the builder (nope)");
	});
});

describe("the spec check", () => {
	test("a good one gives its stories", () => {
		expect(good(checkSpec(SPEC))).toEqual({ stories: [{ number: 1, text: "As a user I can log in." }], repos: [], order: [] });
	});
	test("says everything that is missing", () => {
		const said = wrong(checkSpec("# X\n\n## User Stories\n\n1. a\n3. b\n\n## Testing Decisions\n\nUnit tests.\n\n## Open unknowns\n\n- Which colour?\n"));
		for (const part of ["`## Solution` is missing", "found 1, 3", "seam", "`Open unknowns` must be empty"]) expect(said).toContain(part);
	});
	const member = (name: string, reference = false): Member => ({ name, slug: `a/${name}`, gitlab: null, origin: "", base: "main", reference, checks: [], ci: name !== "app" });
	const members = [member("app"), member("api"), member("guide", true)];
	const withRepos = (repos: string) => checkSpec(`${SPEC}\n## Repos\n\n${repos}\n`, members);
	test("a home with members says what the story does with each repo", () => {
		// The way the MVP's specs have it: no blank line before the order.
		const spec = good(withRepos("- `app`: changes\n- `api`: changes\n- `guide`: reads\nMerge order: `api`, `app`"));
		expect(spec).toMatchObject({ repos: [{ name: "app", access: "changes" }, { name: "api", access: "changes" }, { name: "guide", access: "reads" }], order: ["api", "app"] });
		expect(plansOf(spec, members, false)).toEqual([
			{ name: "api", access: "changes", after: [], ci: true },
			{ name: "app", access: "changes", after: [], ci: false },
			{ name: "guide", access: "reads", after: [], ci: false },
			{ name: "home", access: "changes", after: ["api", "app"], ci: false },
		]);
		expect(good(withRepos("* api: Changes.\n* home: changes\n**Merge order:** api"))).toMatchObject({ repos: [{ name: "api", access: "changes" }], order: ["api"] });
		expect(good(withRepos("- api: changes\n- app: changes\nMerge order: app → api")).order).toEqual(["app", "api"]);
		expect(good(withRepos("- api: changes\n- app: changes")).order).toEqual([]);
	});
	test("and is told what is wrong with that", () => {
		expect(wrong(checkSpec(SPEC, members))).toContain("`## Repos` is missing. It says what the story does with each repo (`app`, `api`, `guide`), such as");
		const said = wrong(withRepos("- `web`: changes\n- `guide`: changes\n- `app`: maybe\n- `api`: reads\n- `api`: reads"));
		for (const part of ["names `web`, which is not a member", "`guide` is a reference", "say `changes` or `reads` for `app`", "lists `api` twice"]) expect(said).toContain(part);
		expect(wrong(withRepos("- `api`: reads"))).toContain("no repo that the story changes");
		expect(wrong(withRepos("- `api`: changes\n- `app`: changes\nMerge order: `api`"))).toContain("name each repo that changes once: `api`, `app`");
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

test("what agents may read after all", () => {
	const of = (text: string) => parseMachine(`${text}\nexecutors: { a: { model: m } }`);
	const good = of('mayRead: ["~/.npmrc", $OPENAI_API_KEY]');
	expect("ok" in good && good.ok.executors.a?.mayRead).toEqual(["~/.npmrc", "$OPENAI_API_KEY"]);
	expect(of("mayRead: [.npmrc]")).toEqual({ problems: [expect.stringContaining("mayRead: .npmrc must be a path")] });
});
