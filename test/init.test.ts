import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exec } from "../src/exec.ts";
import type { Api } from "../src/forge/api.ts";
import { gitWith } from "../src/git/git.ts";
import { guessChecks, init, slugOf } from "../src/init.ts";
import { loadMachine, parseRepo } from "../src/intake/config.ts";
import { checkSpec } from "../src/intake/spec.ts";

let root = "";
let repo = "";
const git = gitWith(exec);
beforeEach(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "flywheel-init-")));
	repo = join(root, "app & more");
	mkdirSync(repo);
	await git(repo, "init", "-q");
	await git(repo, "remote", "add", "origin", "git@github.com:acme/app.git");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function fake({ isPrivate = true, labels = [] as string[], refuses = false } = {}) {
	const made: string[] = [];
	const call = async (method: string, path: string, body?: unknown) => {
		if (method === "GET") return { full_name: "acme/app", private: isPrivate, default_branch: "trunk" };
		if (refuses) throw new Error("no rights");
		made.push(`${path} ${(body as { name: string }).name}`);
		return {};
	};
	return { made, api: Object.assign(call, { all: async () => labels.map((name) => ({ name })), text: async () => "" }) as unknown as Api };
}
const home = () => join(root, "home");
const run = (api: Api, checks: string[] = []) => init({ home: home(), cwd: repo, git, api, checks });
const repoConfig = () => {
	const parsed = parseRepo(readFileSync(join(repo, ".agents/flywheel.yaml"), "utf8"));
	if ("problems" in parsed) throw new Error(parsed.problems.join("\n"));
	return parsed.ok;
};

test("a first run writes configs that Flywheel can read, and the label", async () => {
	const { api, made } = fake();
	await run(api, ['test "a b" = "a b"']);
	const machine = loadMachine(home());
	expect("ok" in machine && machine.ok.repos).toEqual([{ slug: "acme/app", path: repo }]);
	expect(repoConfig()).toMatchObject({ base: "trunk", checks: ['test "a b" = "a b"'], roles: { builder: ["strong", "fast"], reviewer: ["fast", "strong"] }, ci: true, public: false });
	expect(made).toEqual(["repos/acme/app/labels flywheel"]);
});

test("a second run changes nothing", async () => {
	await run(fake().api);
	const files = [join(home(), "config.yaml"), join(repo, ".agents/flywheel.yaml")];
	const before = files.map((file) => readFileSync(file, "utf8"));
	const { api, made } = fake({ labels: ["Flywheel"] });
	await run(api, ["other"]);
	expect(files.map((file) => readFileSync(file, "utf8"))).toEqual(before);
	expect(made).toEqual([]);
});

test("a config that is there keeps its repos, names the executors and gives the label", async () => {
	mkdirSync(home());
	const text = "# mine\nexecutors: { opus: { model: opus }, p: { harness: pi, model: x } }\nrepos: [{ slug: a/b, path: /x }]\n";
	writeFileSync(join(home(), "config.yaml"), text);
	const said = await run(fake().api);
	expect(readFileSync(join(home(), "config.yaml"), "utf8")).toBe(text);
	expect(said).toContain(`- { slug: "acme/app", path: ${JSON.stringify(repo)} }`);
	expect(repoConfig().roles).toEqual({ builder: ["opus", "p"], reviewer: ["p", "opus"] });

	writeFileSync(join(repo, ".agents/flywheel.yaml"), "label: robots\nroles: { builder: [opus], reviewer: [opus] }\n");
	const { api, made } = fake();
	await run(api);
	expect(made).toEqual(["repos/acme/app/labels robots"]);
});

test("whoever joins a repo hears which executors it asks for", async () => {
	mkdirSync(join(repo, ".agents"));
	const file = join(repo, ".agents/flywheel.yaml");
	writeFileSync(file, "roles: { builder: [big], reviewer: [small, big] }\n");
	expect(await run(fake().api)).toContain("builder: big; reviewer: small or big");
	writeFileSync(file, "roles: { builder: [strong], reviewer: [fast] }\n");
	expect(await run(fake().api)).not.toContain("executors");
});

test("a public repo is not opened to strangers without the dev's word", async () => {
	expect(await run(fake({ isPrivate: false }).api)).toContain("public: true");
	expect(repoConfig().public).toBe(false);
});

test("without a login nothing is written, and a label that is refused is left to the dev", async () => {
	const { api } = fake();
	const signedOut = Object.assign(async () => Promise.reject(new Error("gh auth login")), { all: api.all, text: api.text }) as unknown as Api;
	expect(run(signedOut)).rejects.toThrow("gh auth login");
	expect(existsSync(home()) || existsSync(join(repo, ".agents"))).toBe(false);
	expect(await run(fake({ refuses: true }).api)).toContain("no rights");
});

test("checks are guessed from package.json", () => {
	expect(guessChecks(repo)).toEqual([]);
	writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', dev: "x" } }));
	expect(guessChecks(repo)).toEqual([]);
	writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { test: "vitest run", lint: "eslint ." } }));
	writeFileSync(join(repo, "pnpm-lock.yaml"), "");
	expect(guessChecks(repo)).toEqual(["pnpm install --frozen-lockfile", "pnpm run lint", "pnpm run test"]);
});

test("a remote's address names the repo", () => {
	for (const origin of ["git@github.com:acme/app.git", "https://github.com/acme/app", "ssh://git@github.com/acme/app.git/", "git@work:acme/app"]) expect(slugOf(origin)).toBe("acme/app");
	expect(slugOf("")).toBeNull();
});

test("the spec that the guide gives to copy passes the check", () => {
	const guide = readFileSync(new URL("../docs/spec.md", import.meta.url), "utf8");
	const template = /^````markdown\n([\s\S]*?)^````$/m.exec(guide)?.[1] ?? "";
	expect(checkSpec(template)).toMatchObject({ ok: { stories: [{ number: 1 }, { number: 2 }] } });
});
