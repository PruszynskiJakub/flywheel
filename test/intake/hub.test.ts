import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runsOf } from "../../src/run/runs.ts";
import { statusText } from "../../src/view/status.ts";
import { APPROVE, BUILD, git } from "../run/fixture.ts";
import { SPEC, watched } from "./fixture.ts";

const REPOS = "\n## Repos\n\n- `app`: changes\n- `api`: changes\n- `guide`: reads\nMerge order: `api`, `app`\n";
/** Work in both members, and their PR texts. */
const MEMBERS = `for repo in api app; do echo "$run" >> ../$repo/app.txt; git -C ../$repo commit -qam "Let users log in"; printf '# Log in to %s\\n\\nUsers can log in.\\n' $repo > $spec/pr-$repo.md; done; commit prs`;

test.concurrent("a hub: members first, then the home, and no word of the home in a member", async () => {
	const it = await watched(
		`case $run in
1-builder) echo x >> ../api/app.txt; git -C ../api commit -qam "Log in (#1)"; echo "See acme/home" > $spec/pr-api.md
	${BUILD} > "$FLYWHEEL_RUN_DIR/refusal"
	git -C ../api reset -q --hard origin/main; ${MEMBERS}; fw finish --outcome ready --summary done --next none;;
*builder) echo both > ../app/app.txt; git -C ../app commit -qam "Merge main"; ${BUILD};;
*) ${APPROVE};;
esac`,
		true,
	);
	const { github, home } = it;
	// As in a home that holds specs only: no CI ever shows up there.
	github.checks = async (sha) => ((await git.ask(it.real.at("origin", "home"), "cat-file", "-e", sha)) ? [] : [{ name: "test", status: "completed", conclusion: "success" }]);
	it.label();
	await it.spec(SPEC);
	await it.pass();
	expect(it.comments("spec:")[0]).toContain("`## Repos` is missing");
	await it.spec(SPEC + REPOS);
	await it.until(it.waitsFor("merge"));

	const run = join(runsOf(home, "acme/home#1"), "1-builder");
	const refusal = readFileSync(join(run, "refusal"), "utf8");
	for (const part of ["api/ would give away what must not leave", "the commit message names the home's issue, #1", "app/ has no commits", "pr-app.md is missing", "a first line `# <title>`", "it names the home, acme/home"]) expect(refusal).toContain(part);
	const prompt = readFileSync(join(run, "stdin"), "utf8");
	for (const part of ["`api/`, `app/` may belong to people who must not learn", "merged in this order: `api/`, `app/`", "`guide/`: read only"]) expect(prompt).toContain(part);

	expect(github.pulls.map(({ repo, title, draft }) => [repo, title, draft])).toEqual([["acme/api", "Log in to api", false], ["acme/app", "Log in to app", false], ["acme/home", "Log in", true]]);
	const [api, app, main] = github.pulls.map((pull) => pull.body) as [string, string, string];
	expect(api).toBe("Users can log in.\n\n---\n\n**Related:**\n\n- acme/app: https://github.com/acme/app/pull/11\n\n**Merge order:** acme/api → acme/app\n");
	expect(app).toContain("- acme/api: https://github.com/acme/api/pull/10");
	expect(main).toContain("Closes #1");
	expect(main).toContain("Merge these first, in this order");
	expect(statusText([it.story()], it.now())).toContain("READY FOR YOU TO MERGE, in this order\n        api  https://github.com/acme/api/pull/10\n        app  https://github.com/acme/app/pull/11");
	// The dev's identity in the home is used in the clones Flywheel makes.
	expect(await git(join(home, "clones", "acme__api"), "log", "-1", "--format=%ae", "flywheel/1-login")).toBe("test@example.com");

	// The first one lands, and main moves under the second.
	await it.merge(0);
	await it.real.mateCommits("app", "app.txt", "theirs\n");
	await it.until(() => it.story().runs.length > 2);
	await it.until(it.waitsFor("merge"));
	const repair = readFileSync(join(runsOf(home, "acme/home#1"), "3-builder", "stdin"), "utf8");
	expect(repair).toContain("`api/`: read only, at `origin/main`, which holds this story's work: its PR has merged");
	expect(repair).toContain("these files are in conflict: `app.txt`");
	expect(github.pulls[2]?.draft).toBe(true);

	await it.merge(1);
	await it.until(() => github.pulls[2]?.draft === false);
	expect(github.pulls[2]?.body).toContain("These have merged");
	await it.until(it.waitsFor("merge"));
	expect(statusText([it.story()], it.now())).toContain("READY FOR YOU TO MERGE  https://github.com/acme/home/pull/12");
	await it.merge(2);
	await it.until(() => "over" in it.next());
	expect(it.next()).toEqual({ over: "merged" });
	expect(github.issues.get(1)?.labels).toEqual(["bug"]);
	expect(github.comments.every((comment) => comment.issue === 1)).toBe(true);
	expect(await it.real.show("api", "main", "app.txt")).toBe("one\n1-builder");
	expect(await git(it.real.at("origin", "guide"), "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
	for (const name of ["api", "app"]) expect(await git(it.real.at("origin", name), "log", "--all", "-p", "--format=%B")).not.toMatch(/acme\/home|#1\b|\.agents/);
	expect(it.logs.filter((line) => /failed|cannot/.test(line) && !line.includes("Repos"))).toEqual([]);
}, 60_000);

test.concurrent("a member that cannot be cloned holds the story; other repos on a changed spec are refused", async () => {
	const it = await watched('fw finish --outcome blocked --summary "No access" --next "Ask"', true);
	it.label();
	await it.spec(SPEC + REPOS);
	const origin = it.real.at("origin", "app");
	await git(it.real.root, "clone", "--quiet", "--bare", origin, `${origin}.away`);
	rmSync(origin, { recursive: true });
	// One begins to prepare the run, the next hears how it went.
	await it.pass(2);
	expect(it.next()).toMatchObject({ wait: { for: "retry", error: expect.stringContaining("clone") } });
	expect(existsSync(join(it.home, "clones", "acme__app"))).toBe(false);
	await git(it.real.root, "clone", "--quiet", "--bare", `${origin}.away`, origin);
	it.later(2);
	await it.until(it.waitsFor("dev"));

	await it.spec(SPEC + REPOS.replace("- `guide`: reads\n", ""));
	it.ask();
	await it.pass(2);
	expect(it.waitsFor("dev")()).toBe(true);
	expect(it.comments("spec:")[0]).toContain("other repos (api changes, app changes) than the story began with (api changes, app changes, guide reads)");
}, 60_000);

test.concurrent("a member on a GitLab: its MR goes there, and the VPN may be off for a while", async () => {
	const it = await watched(`case $run in *builder) ${MEMBERS}; ${BUILD};; 4-reviewer) echo '{"statuses":[{"id":"D1","status":"fixed"}],"findings":[],"unverified":[]}' | review;; *) ${APPROVE};; esac`, true, "gitlab.acme.test");
	const { github, gitlab, home } = it;
	it.label();
	await it.spec(SPEC + REPOS);
	await it.until(() => it.journal.stories().length > 0 && it.story().runs.length === 2);
	gitlab.down = 'Get "https://gitlab.acme.test/api/v4/x": dial tcp: lookup gitlab.acme.test: no such host';
	await it.until(it.waitsFor("retry"));
	expect(it.next()).toMatchObject({ wait: { error: expect.stringContaining("no such host") } });
	expect(it.story().stop).toBeNull();
	gitlab.down = null;
	it.later(10);
	await it.until(it.waitsFor("merge"));

	expect(existsSync(join(home, "clones", "gitlab.acme.test__acme__mobile__app"))).toBe(true);
	expect([...gitlab.hosts]).toEqual(["gitlab.acme.test"]);
	expect(gitlab.merges.map(({ repo, title, base, branch }) => [repo, title, base, branch])).toEqual([["acme/mobile/app", "Log in to app", "main", "flywheel/1-login"]]);
	expect(gitlab.merges[0]?.body).toBe("Users can log in.\n\n---\n\n**Related:**\n\n- acme/api: https://github.com/acme/api/pull/10\n\n**Merge order:** acme/api → acme/mobile/app\n");
	expect(github.pulls.map(({ repo, draft }) => [repo, draft])).toEqual([["acme/api", false], ["acme/home", true]]);
	expect(github.pulls[1]?.body).toContain("- acme/mobile/app: https://gitlab.acme.test/acme/mobile/app/-/merge_requests/3");

	// What the dev writes on the MR goes to a builder; what others write there does not.
	gitlab.notes.push("Looks good", "Flywheel: use the short name\n");
	gitlab.may = false;
	it.rested();
	await it.pass(2);
	expect(it.waitsFor("merge")()).toBe(true);
	gitlab.may = true;
	it.rested();
	await it.until(() => it.story().runs.length === 4);
	expect(it.story().wishes).toEqual([{ id: "D1", text: "(on the app PR) use the short name", after: 2 }]);
	await it.until(it.waitsFor("merge"));

	// Out of reach while the story waits for people: that is no reason to stop.
	const facts = it.journal.read("acme/home#1").length;
	it.later(600);
	for (const port of [50001, 50002, 50003]) {
		gitlab.down = `read tcp 10.0.0.2:${port}->10.0.0.9:443: connection reset by peer`;
		await it.pass();
	}
	expect(it.waitsFor("forge")()).toBe(true);
	expect(it.journal.read("acme/home#1")).toHaveLength(facts + 1);
	gitlab.down = null;
	await it.merge(0);
	await it.mergeOnGitLab();
	await it.until(() => github.pulls[1]?.draft === false);
	await it.until(it.waitsFor("merge"));
	await it.merge(1);
	await it.until(() => "over" in it.next());
	expect(it.next()).toEqual({ over: "merged" });
	expect(gitlab.writes).toEqual(["open 3", "edit 3", "edit 3"]);
}, 60_000);
