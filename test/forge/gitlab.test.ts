import { describe, expect, test } from "bun:test";
import type { ExecResult } from "../../src/exec.ts";
import { gitlab, gitlabApi, harmless, mergeOf, type RawMerge } from "../../src/forge/gitlab.ts";
import type { Target } from "../../src/forge/pulls.ts";
import { Unreachable } from "../../src/kernel/tick.ts";
import { banner } from "./fake-gitlab.ts";

const HOST = "gitlab.acme.test";
const MR: RawMerge = { iid: 3, web_url: "u/3", title: "Draft: Log in", description: "Old", state: "opened", draft: true, sha: "head", source_project_id: 1, target_project_id: 1, has_conflicts: false, merge_status: "can_be_merged", detailed_merge_status: "draft_status", head_pipeline: { id: 9, sha: "head", status: "success" } };
const target: Target = { slug: "acme/platform/api", gitlab: HOST, wall: { slug: "me/acme-home", issue: 7 } };

/** Answers by `METHOD path`, and what was sent. */
function served(answers: Record<string, unknown>) {
	const sent: { readonly to: string; readonly body: Record<string, unknown> | null }[] = [];
	const api = gitlabApi(async ({ argv, stdin }) => {
		expect(argv.slice(0, 4)).toEqual(["glab", "api", "--hostname", HOST]);
		const to = `${argv[5]} ${argv[6]}`;
		sent.push({ to, body: stdin === undefined ? null : (JSON.parse(stdin) as Record<string, unknown>) });
		if (!(to in answers)) throw new Error(`nobody asked for ${to}`);
		return { code: 0, stdout: JSON.stringify(answers[to]), stderr: "", timedOut: false };
	}, HOST);
	return { pulls: gitlab(api), sent };
}
const P = "projects/acme%2Fplatform%2Fapi";

describe("trouble with glab", () => {
	const failsWith = (result: Partial<ExecResult>): Promise<unknown> => gitlabApi(async () => ({ code: 1, stdout: "", stderr: "", timedOut: false, ...result }), HOST)("GET", "user").catch((error: unknown) => error);

	test("not being able to ask, as without the VPN, is no refusal", async () => {
		for (const words of [`Get "https://${HOST}/api/v4/user": dial tcp: lookup ${HOST}: no such host`, `Get "https://${HOST}/api/v4/user": context deadline exceeded`, "dial tcp 127.0.0.1:9: connect: connection refused"]) {
			const error = await failsWith(banner(words));
			expect(error).toBeInstanceOf(Unreachable);
			expect(String(error)).toContain(words);
		}
		expect(await failsWith({ stderr: "glab: HTTP 502\n", stdout: "<html>" })).toBeInstanceOf(Unreachable);
		expect(await failsWith({ stderr: "glab: 401 Unauthorized (HTTP 401)\n" })).toBeInstanceOf(Unreachable);
		expect(await failsWith({ timedOut: true })).toBeInstanceOf(Unreachable);
		expect(await failsWith({ code: 0, stdout: "<html>Sign in</html>" })).toBeInstanceOf(Unreachable);
	});

	test("a refusal says what GitLab said", async () => {
		const error = await failsWith({ stdout: '{"message":["Another open merge request already exists: !7"]}', stderr: "glab: map[message:[Another open merge request already exists: !7]]\n" });
		expect(error).not.toBeInstanceOf(Unreachable);
		expect(String(error)).toContain("Another open merge request already exists: !7");
		expect(String(await failsWith({ stdout: '{"message":{"base":["is bad"]}}', stderr: "glab: map[base:[is bad]] (HTTP 400)\n" }))).toContain('(HTTP 400) ({"base":["is bad"]})');
	});
});

test("whether it can merge, also as a draft", () => {
	const merge = (over: Partial<RawMerge>) => mergeOf({ ...MR, ...over });
	expect(merge({})).toBe("clean");
	expect(merge({ detailed_merge_status: "not_approved" })).toBe("clean");
	expect(merge({ has_conflicts: true, merge_status: "cannot_be_merged" })).toBe("conflict");
	expect(merge({ detailed_merge_status: "need_rebase" })).toBe("behind");
	for (const merge_status of ["unchecked", "checking", "cannot_be_merged_recheck"]) expect(merge({ merge_status })).toBe("unknown");
	expect(merge({ detailed_merge_status: "preparing" })).toBe("unknown");
	expect(merge({ state: "locked" })).toBe("unknown");
});

test("what CI adds up to", async () => {
	const look = async (pipeline: RawMerge["head_pipeline"], more: Record<string, unknown> = {}) => {
		const state = await served({ [`GET ${P}/merge_requests/3`]: { ...MR, head_pipeline: pipeline }, ...more }).pulls.look(target.slug, 3);
		return state.is === "open" ? [state.ci, ...state.failing].join(" ") : state.is;
	};
	const jobs = (...names: string[]) => ({ [`GET ${P}/pipelines/9/jobs?scope=failed&per_page=100`]: names.map((name) => ({ name, allow_failure: name === "lint" })) });
	const at = (status: string, sha = "head") => ({ id: 9, sha, status });
	expect(await look(null)).toBe("none");
	expect(await look(at("success"))).toBe("green");
	expect(await look(at("skipped"))).toBe("none");
	for (const status of ["created", "pending", "running", "manual", "a new one"]) expect(await look(at(status))).toBe("pending");
	expect(await look(at("failed"), jobs("test", "lint"))).toBe("red test");
	expect(await look(at("canceled"), jobs())).toBe("red the pipeline (canceled)");
	// Run on the branch as merged into its target; and left from an earlier push.
	expect(await look(at("success", "m"), { [`GET ${P}/repository/commits/m`]: { parent_ids: ["main", "head"] } })).toBe("green");
	expect(await look(at("success", "old"), { [`GET ${P}/repository/commits/old`]: { parent_ids: ["older"] } })).toBe("none");
	expect(await look(at("success", "next"), { [`GET ${P}/repository/commits/next`]: { parent_ids: ["head"] } })).toBe("none");
});

describe("writing", () => {
	const list = `${P}/merge_requests`;
	const find = `GET ${list}?state=opened&source_branch=flywheel%2F1-x`;
	const proposal = { branch: "flywheel/1-x", base: "main", title: "Log in", body: "Fine\n/merge\n/api/x" };

	test("a new MR is a draft; one of a fork is not taken for ours", async () => {
		const { pulls, sent } = served({ [find]: [{ ...MR, source_project_id: 2 }], [`POST ${list}`]: { ...MR, iid: 4 } });
		expect(await pulls.propose(target, proposal)).toEqual({ number: 4, url: "u/3" });
		expect(sent[1]?.body).toEqual({ source_branch: "flywheel/1-x", target_branch: "main", title: "Draft: Log in", description: "Fine\n /merge\n /api/x" });
	});

	test("an open one gets the new text, once", async () => {
		const { pulls, sent } = served({ [find]: [MR], [`PUT ${list}/3`]: MR });
		await pulls.propose(target, proposal);
		await pulls.propose(target, { ...proposal, body: "Old" });
		expect(sent.map(({ to }) => to)).toEqual([find, `PUT ${list}/3`, find]);
	});

	test("ready takes the draft off, and keeps a title someone changed", async () => {
		const { pulls, sent } = served({ [`GET ${list}/3`]: { ...MR, title: "[Draft] draft: Sign in" }, [`PUT ${list}/3`]: { ...MR, draft: false } });
		await pulls.ready(target, 3, "Done");
		expect(sent[1]?.body).toEqual({ title: "Sign in", description: "Done" });
		const stuck = served({ [`GET ${list}/3`]: MR, [`PUT ${list}/3`]: MR });
		expect(String(await stuck.pulls.ready(target, 3, "Done").catch(String))).toContain("still has acme/platform/api!3 as a draft");
	});

	test("a text that gives the home away is not sent", async () => {
		const { pulls, sent } = served({});
		expect(String(await pulls.propose(target, { ...proposal, title: "Log in (#7)" }).catch(String))).toContain("names the home's issue, #7");
		expect(String(await pulls.ready(target, 3, "See me/acme-home").catch(String))).toContain("names the home, me/acme-home");
		expect(sent).toEqual([]);
	});

	test("a line that GitLab would carry out is only text", () => {
		expect(harmless("/close\nsee /merge\n/Merge now\n// note\n/ x")).toBe(" /close\nsee /merge\n /Merge now\n// note\n/ x");
	});
});

test("why CI failed: the logs of the jobs that count", async () => {
	const pipeline = { id: 9, sha: "head", status: "failed" };
	const answers: Record<string, string> = {
		[`${P}/merge_requests/3`]: JSON.stringify({ ...MR, head_pipeline: pipeline }),
		[`${P}/pipelines/9/jobs?scope=failed&per_page=100`]: JSON.stringify([{ id: 1, name: "test", allow_failure: false, web_url: "https://g/1" }, { id: 2, name: "lint", allow_failure: true }, { id: 3, name: "e2e", allow_failure: false }]),
		[`${P}/jobs/1/trace`]: "section_start:1700000000:script[collapsed=true]\r\x1b[0K\x1b[36mrun\x1b[0m\nit broke\n",
	};
	const api = gitlabApi(async ({ argv }) => {
		const stdout = answers[argv[6] as string];
		return stdout === undefined ? { code: 1, stdout: "", stderr: "glab: 404 Not found (HTTP 404)\n", timedOut: false } : { code: 0, stdout, stderr: "", timedOut: false };
	}, HOST);
	expect(await gitlab(api).failures(target.slug, 3)).toEqual([
		{ name: "test", url: "https://g/1", log: "run\nit broke\n" },
		{ name: "e2e", url: null, log: expect.stringContaining("The log could not be read") },
	]);
});
