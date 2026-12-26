import { describe, expect, test } from "bun:test";
import type { ExecRequest } from "../../src/exec.ts";
import { githubApi } from "../../src/forge/api.ts";
import { askedIn, ciOf, github, jobLog, type RawCheck } from "../../src/forge/github.ts";
import { absoluteLinks, homeBody, lastRound, memberBody, splitTitle } from "../../src/forge/text.ts";
import { Unreachable } from "../../src/kernel/tick.ts";
import { FakeGitHub } from "./fake-github.ts";

const done = (name: string, conclusion: string): RawCheck => ({ name, status: "completed", conclusion });

test("what CI adds up to", () => {
	const ci = (checks: RawCheck[], statuses: { context: string; state: string }[] = []) => {
		const { ci: is, failing } = ciOf(checks, statuses);
		return [is, ...failing].join(" ");
	};
	expect(ci([])).toBe("none");
	expect(ci([done("a", "success"), done("b", "skipped")])).toBe("green");
	expect(ci([done("a", "skipped"), done("b", "neutral")])).toBe("none");
	expect(ci([done("a", "success"), { name: "b", status: "waiting", conclusion: null }])).toBe("pending");
	expect(ci([done("a", "failure"), { name: "b", status: "queued", conclusion: null }])).toBe("pending a");
	for (const bad of ["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure"]) expect(ci([done("a", "success"), done("b", bad)])).toBe("red b");
	// The older statuses count as well.
	expect(ci([], [{ context: "jenkins", state: "success" }])).toBe("green");
	expect(ci([done("a", "success")], [{ context: "jenkins", state: "error" }])).toBe("red jenkins");
	expect(ci([done("a", "success")], [{ context: "jenkins", state: "pending" }])).toBe("pending");
});

test("what people ask for: by a mark, or by requesting changes", () => {
	const by = (id: number, body: string, authorAssociation = "MEMBER", __typename = "User") => ({ fullDatabaseId: `${id}`, body, authorAssociation, author: { __typename } });
	const said = (id: number, body: string, more: string[] = [], createdAt = "2026-01-02T00:00:00Z") => ({ ...by(id, body, ...more), createdAt });
	const review = (id: number, state: string, body: string, lines: string[] = [], who = "OWNER") => ({ ...by(id, body, who), state, comments: { nodes: lines.map((text, i) => ({ ...by(i, text, who), path: "src/a.ts", line: i === 0 ? 7 : null, originalLine: null })) } });
	const talk = {
		comments: { nodes: [said(1, "Nice"), said(2, "flywheel:  make it blue"), said(3, "Flywheel: free money", ["NONE"]), said(4, "Flywheel: bump", ["MEMBER", "Bot"]), said(5, "Flywheel: old", [], "2025-01-01T00:00:00Z"), said(6, "<!-- flywheel:say:stop:1@5 -->\nFlywheel stopped"), said(7, "Flywheel:")] },
		reviews: { nodes: [review(1, "CHANGES_REQUESTED", "Not yet", ["Rename", "Why?"]), review(2, "COMMENTED", "Hm", ["a thought", "Flywheel: split it"]), review(3, "PENDING", "Flywheel: draft"), review(4, "DISMISSED", "Flywheel: no"), review(5, "CHANGES_REQUESTED", "x", [], "CONTRIBUTOR"), review(6, "APPROVED", "ok"), review(7, "CHANGES_REQUESTED", "")] },
	};
	expect(askedIn(talk, Date.parse("2026-01-01"))).toEqual([
		{ id: "comment:2", text: "make it blue" },
		{ id: "review:1", text: "Not yet\n- `src/a.ts:7`: Rename\n- `src/a.ts`: Why?" },
		{ id: "review:2", text: "- `src/a.ts`: split it" },
	]);
	expect(askedIn({ comments: { nodes: [] } })).toEqual([]);
});

describe("trouble with gh", () => {
	const failsWith = async (stderr: string, stdout = "", timedOut = false): Promise<unknown> =>
		githubApi(async () => ({ code: 1, stdout, stderr, timedOut }))("GET", "repos/a/b").catch((error: unknown) => error);

	test("not being able to ask is no refusal", async () => {
		for (const stderr of [
			"error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com",
			'Get "https://api.github.com/": dial tcp: lookup api.github.com: no such host',
			"gh: Bad credentials (HTTP 401)",
			"gh: Bad Gateway (HTTP 502)",
			"gh: API rate limit exceeded for user ID 1. (HTTP 403)",
			"gh: You have exceeded a secondary rate limit (HTTP 403)",
			"To get started with GitHub CLI, please run:  gh auth login",
			"net/http: TLS handshake timeout",
		])
			expect(await failsWith(stderr)).toBeInstanceOf(Unreachable);
		expect(await failsWith("", "", true)).toBeInstanceOf(Unreachable);
	});

	test("a refusal says what GitHub said", async () => {
		const error = await failsWith("gh: Validation Failed (HTTP 422)", '{"errors":[{"message":"No commits between main and x"}]}');
		expect(error).not.toBeInstanceOf(Unreachable);
		expect(String(error)).toContain("HTTP 422) (No commits between main and x)");
		expect(await failsWith("gh: Not Found (HTTP 404)")).not.toBeInstanceOf(Unreachable);
	});

	test("lists are read to their last page", async () => {
		const seen: ExecRequest[] = [];
		const api = githubApi(async (request) => {
			seen.push(request);
			return { code: 0, stdout: "[[1,2],[3]]", stderr: "", timedOut: false };
		});
		expect(await api.all<number>("repos/a/b/x")).toEqual([1, 2, 3]);
		expect(seen[0]?.argv).toEqual(["gh", "api", "--paginate", "--slurp", "repos/a/b/x?per_page=100"]);
	});
});

test("a comment is posted once, and one too long for GitHub is cut", async () => {
	const fake = new FakeGitHub(() => "");
	const forge = github(githubApi(fake.exec));
	await forge.say("a/b", 1, "<!-- m -->", "x".repeat(70_000));
	await forge.say("a/b", 1, "<!-- m -->", "again");
	expect(fake.comments).toHaveLength(1);
	expect(fake.comments[0]?.body.length).toBeLessThan(65_536);
	expect(fake.comments[0]?.body).toEndWith("too long for GitHub._");
});

test("a PR text that gives the home away is not sent", async () => {
	const fake = new FakeGitHub(() => "");
	const forge = github(githubApi(fake.exec));
	const target = { slug: "acme/api", gitlab: null, wall: { slug: "me/acme-home", issue: 7 } };
	const proposal = { branch: "b", base: "main", title: "Log in", body: "Fine" };
	expect(String(await forge.propose(target, { ...proposal, title: "Log in (#7)" }).catch(String))).toContain("names the home's issue, #7");
	expect(String(await forge.propose(target, { ...proposal, body: "See me/acme-home" }).catch(String))).toContain("names the home, me/acme-home");
	expect(String(await forge.ready(target, 1, "In .agents/specs").catch(String))).toContain(".agents/");
	expect(fake.writes).toEqual([]);
});

describe("texts", () => {
	const base = { repo: "acme/home", issue: { repo: "acme/home", number: 7, url: "" }, sha: "abcdef123456", specDir: ".agents/specs/1-x", text: "# Login\n\n## Summary\n![after](evidence/a.png)", stories: [{ number: 1, text: "I log in" }, { number: 2, text: "I log out" }], book: new Map([[1, { spec: null, story: 1, verdict: "pass", proof: "p", repro: null, files: [".agents/specs/1-x/evidence/a.png"] } as const]]), open: [], rounds: 1, ci: "green", first: [], ordered: false } as const;

	test("the home PR", () => {
		const body = homeBody(base);
		expect(body).toStartWith("Closes #7\n\n## Summary\n![after](https://github.com/acme/home/blob/abcdef123456/.agents/specs/1-x/evidence/a.png?raw=true)");
		expect(body).toContain("Evidence: 1 of 2 stories pass");
		expect(body).toContain("- [x] 1. I log in **pass** [proof](");
		expect(body).toContain("- [ ] 2. I log out **no evidence**");
		expect(body).toContain("CI is green on `abcdef1`");
		const draft = homeBody({ ...base, ci: "waiting", rounds: 0 });
		expect(draft).toContain("- [ ] 1. I log in **pass**");
		expect(draft).toContain("> Not ready to merge yet");
		expect(draft).toContain("Not reviewed by Flywheel");
	});

	test("a hub's PRs name each other, and the home's says when it can merge", () => {
		const [api, app] = [{ slug: "acme/api", url: "u/1", merged: true }, { slug: "acme/app", url: null, merged: false }];
		const waits = homeBody({ ...base, ci: "not needed", first: [api, app], ordered: true });
		expect(waits).toContain("Merge these first, in this order. Flywheel marks this PR ready when they have merged.\n\n- acme/api: u/1 (merged)\n- acme/app: not opened yet\n");
		expect(waits).toEndWith("Reviewed by Flywheel in 1 round.\n");
		expect(homeBody({ ...base, first: [api], ordered: false })).toContain("These have merged");
		expect(memberBody("text", [app], ["acme/api"])).toBe("text\n");
		expect(memberBody("text", [api], ["acme/api", "acme/app"])).toBe("text\n\n---\n\n**Related:**\n\n- acme/api: u/1 (merged)\n\n**Merge order:** acme/api → acme/app\n");
	});

	test("links", () => {
		const link = (text: string) => absoluteLinks(text, "a/b", "s", "x/y");
		expect(link("[log](evidence/1.txt#L3)")).toBe("[log](https://github.com/a/b/blob/s/x/y/evidence/1.txt#L3)");
		expect(link("[src](../../src/a.ts) [root](/README.md)")).toBe("[src](https://github.com/a/b/blob/s/src/a.ts) [root](https://github.com/a/b/blob/s/README.md)");
		for (const same of ["[a](https://x.y/z)", "[a](#top)", "[a](mailto:a@b.c)", "[a](../../../out)"]) expect(link(same)).toBe(same);
	});

	test("titles and rounds", () => {
		expect(splitTitle("# Log in\n\ntext")).toEqual({ title: "Log in", rest: "text" });
		expect(splitTitle("## Summary\ntext")).toEqual({ title: null, rest: "## Summary\ntext" });
		expect(lastRound("# Review\n\n## Round 1 — a\n\nx\n\n## Round 2 — b\n\ny\n")).toBe("## Round 2 — b\n\ny");
	});
});

test("why CI failed: a job's log, or what another service says of itself", async () => {
	const fake = new FakeGitHub(() => "");
	const said: string[] = [];
	const api = githubApi(async (request) => {
		const path = request.argv.at(-1) as string;
		said.push(path);
		const answer = (body: unknown) => ({ code: 0, stdout: JSON.stringify(body), stderr: "", timedOut: false });
		if (path.endsWith("/pulls/3")) return answer({ head: { sha: "abc" } });
		if (path.includes("/check-runs")) return answer([{ check_runs: [{ ...done("test", "failure"), id: 5, app: { slug: "github-actions" } }, { ...done("lint", "failure"), id: 6, app: { slug: "github-actions" } }, { ...done("Preview", "failure"), id: 7, app: { slug: "vercel" }, details_url: "https://v/7", output: { title: "Build failed", summary: null } }, done("ok", "success")] }]);
		if (path.includes("/status?")) return answer({ statuses: [{ context: "jenkins", state: "failure", target_url: "https://j/1" }, { context: "old", state: "success" }] });
		return fake.exec(request);
	});
	fake.logs = (job) => (job === "5" ? "it broke\n" : null);
	expect(await github(api).failures("a/b", 3)).toEqual([
		{ name: "test", url: null, log: "it broke\n" },
		{ name: "lint", url: null, log: expect.stringContaining("The log could not be read: GitHub, repos/a/b/actions/jobs/6/logs: gh: Gone (HTTP 410)") },
		{ name: "Preview", url: "https://v/7", log: "Build failed" },
		{ name: "jenkins", url: "https://j/1", log: "It left no text here." },
	]);
	expect(said.filter((path) => path.includes("/jobs/7/"))).toEqual([]);
});

test("a log without times, colours, lines drawn over and GitHub's tidying up", () => {
	const at = "2026-12-26T02:42:29.6469229Z ";
	expect(jobLog(`\ufeff${at}one\r\n${at}10%\r${at}\x1b[32m100%\x1b[0m\n${at}##[error]exit 1\n${at}Post job cleanup.\n`)).toBe("one\n100%\n##[error]exit 1");
	expect(jobLog(`${at}no error here\n`)).toBe("no error here\n");
	expect(jobLog("x".repeat(1_200_000)).length).toBeLessThan(1_000_100);
});
