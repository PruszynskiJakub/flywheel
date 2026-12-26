/** Merge requests on a GitLab, over `glab`. Issues stay on GitHub, with the home. */
import type { Exec, ExecResult } from "../exec.ts";
import type { RepoState, Sha } from "../kernel/fact.ts";
import { Unreachable } from "../kernel/tick.ts";
import { checked, type Failure, fit, isMarked, logOr, plainLog, type Pulls, type Slug, unmarked } from "./pulls.ts";

export interface GitLabApi {
	<T>(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<T>;
	/** What is no JSON, such as a log. */
	text(path: string): Promise<string>;
}

/** How glab says that GitLab could not be asked, as without the VPN, or did not accept who was asking. Anything else is a refusal. */
const UNREACHABLE = [
	/HTTP (401|429|5\d\d)/,
	/dial tcp|no such host|network is (down|unreachable)|no route to host/i,
	/deadline exceeded|timeout|timed out|connection (reset|refused)|unexpected EOF|: EOF/i,
];

export function gitlabApi(exec: Exec, host: string, bin = "glab"): GitLabApi {
	// It would look for updates, and tell of them where errors are told.
	const env = { ...process.env, GLAB_CHECK_UPDATE: "false" };
	const call = async (method: string, path: string, body?: unknown): Promise<string> => {
		const input = body === undefined ? [] : ["-H", "Content-Type: application/json", "--input", "-"];
		const result = await exec({ argv: [bin, "api", "--hostname", host, "--method", method, path, ...input], env, timeoutMs: 60_000, ...(body === undefined ? {} : { stdin: JSON.stringify(body) }) });
		const at = `GitLab at ${host}, ${path}`;
		if (result.code !== 0) {
			const why = `${at}: ${reason(result)}`;
			throw result.timedOut || UNREACHABLE.some((pattern) => pattern.test(result.stderr)) ? new Unreachable(why) : new Error(why);
		}
		return result.stdout;
	};
	const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
		const answer = await call(method, path, body);
		try {
			return JSON.parse(answer) as T;
		} catch {
			// A sign-in page of the network in between, as a rule.
			throw new Unreachable(`GitLab at ${host}, ${path}: the answer is not JSON`);
		}
	};
	return Object.assign(api, { text: (path: string): Promise<string> => call("GET", path) });
}

/** glab puts its own errors in a banner. GitLab's answer goes to stdout, with the details. */
function reason(result: ExecResult): string {
	if (result.timedOut) return "timed out";
	const line = result.stderr.split("\n").map((text) => text.trim()).find((text) => text !== "" && text !== "ERROR") ?? `exit ${result.code}`;
	try {
		const { message } = JSON.parse(result.stdout) as { message?: unknown };
		const details = typeof message === "string" ? message : Array.isArray(message) ? message.join("; ") : JSON.stringify(message);
		return !details || line.includes(details) ? line : /HTTP \d+/.test(line) ? `${line} (${details})` : details;
	} catch {
		return line;
	}
}

export interface RawPipeline {
	readonly id: number;
	readonly sha: Sha;
	readonly status: string;
}
export interface RawJob {
	readonly id: number;
	readonly name: string;
	readonly allow_failure: boolean;
	readonly web_url?: string;
}
export interface RawMerge {
	readonly iid: number;
	readonly web_url: string;
	readonly title: string;
	readonly description: string | null;
	/** `locked` for the moment in which it is being merged. */
	readonly state: "opened" | "closed" | "merged" | "locked";
	readonly draft: boolean;
	readonly sha: Sha;
	readonly source_project_id: number;
	readonly target_project_id: number;
	readonly has_conflicts: boolean;
	/** Says whether git can merge it, also while something else, such as the draft, holds it back. */
	readonly merge_status: string;
	/** The first thing that holds it back. */
	readonly detailed_merge_status: string;
	/** Only when one is asked for by its number. */
	readonly head_pipeline?: RawPipeline | null;
}

export interface RawNote {
	readonly id: number;
	readonly body: string;
	/** Written by GitLab: who did what. */
	readonly system: boolean;
	readonly author: { readonly id: number };
	/** For a comment on a line. */
	readonly position?: { readonly new_path: string | null; readonly new_line: number | null } | null;
}
/** From this level on a member may push. */
const DEVELOPER = 30;

/** Everything else is still going, or waits for a person to press a button. */
const PIPELINE: Readonly<Record<string, "green" | "red" | "none">> = { success: "green", failed: "red", canceled: "red", skipped: "none" };

export function mergeOf(raw: Pick<RawMerge, "state" | "has_conflicts" | "merge_status" | "detailed_merge_status">): "clean" | "conflict" | "behind" | "unknown" {
	if (raw.state === "locked" || ["unchecked", "checking", "cannot_be_merged_recheck"].includes(raw.merge_status) || ["unchecked", "checking", "preparing"].includes(raw.detailed_merge_status)) return "unknown";
	if (raw.has_conflicts || raw.detailed_merge_status === "conflict") return "conflict";
	return raw.detailed_merge_status === "need_rebase" ? "behind" : "clean";
}

/** GitLab carries out a line such as `/merge` in a text it is sent. With a space in front it is only text. */
export const harmless = (text: string): string => text.replace(/^\/(?=[a-z])/gim, " /");

const MAX_BODY = 1_000_000;
const bodyOf = (text: string): string => fit(harmless(text), MAX_BODY, "GitLab");

/** GitLab knows a draft by its title. */
const undraft = (title: string): string => title.replace(/^(\s*(\[draft\]|\(draft\)|draft:))+\s*/i, "");

export function gitlab(api: GitLabApi): Pulls {
	const at = (repo: Slug): string => `projects/${encodeURIComponent(repo)}`;

	/** A pipeline may run on the branch as merged into its target. That commit is GitLab's own, with the branch's head as a parent. */
	async function isAbout(repo: Slug, pipeline: RawPipeline, head: Sha): Promise<boolean> {
		if (pipeline.sha === head) return true;
		const { parent_ids } = await api<{ parent_ids: readonly Sha[] }>("GET", `${at(repo)}/repository/commits/${pipeline.sha}`);
		return parent_ids.length > 1 && parent_ids.includes(head);
	}

	const failedJobs = async (repo: Slug, pipeline: RawPipeline): Promise<readonly RawJob[]> =>
		(await api<readonly RawJob[]>("GET", `${at(repo)}/pipelines/${pipeline.id}/jobs?scope=failed&per_page=100`)).filter((job) => !job.allow_failure);

	async function ciOf(repo: Slug, { head_pipeline: pipeline, sha }: RawMerge): Promise<{ readonly ci: "none" | "pending" | "green" | "red"; readonly failing: readonly string[] }> {
		if (!pipeline || !(await isAbout(repo, pipeline, sha))) return { ci: "none", failing: [] };
		const ci = PIPELINE[pipeline.status] ?? "pending";
		if (ci !== "red") return { ci, failing: [] };
		const failing = [...new Set((await failedJobs(repo, pipeline)).map((job) => job.name))].sort();
		// None: it was canceled, its file is wrong, or a pipeline that it started has failed.
		return { ci, failing: failing.length > 0 ? failing : [`the pipeline (${pipeline.status})`] };
	}

	return {
		async look(repo, number): Promise<RepoState> {
			const raw = await api<RawMerge>("GET", `${at(repo)}/merge_requests/${number}`);
			if (raw.state === "merged" || raw.state === "closed") return { is: raw.state };
			return { is: "open", head: raw.sha, merge: mergeOf(raw), ...(await ciOf(repo, raw)) };
		},

		async failures(repo, number): Promise<Failure[]> {
			const raw = await api<RawMerge>("GET", `${at(repo)}/merge_requests/${number}`);
			if (!raw.head_pipeline || !(await isAbout(repo, raw.head_pipeline, raw.sha))) return [];
			const jobs = await failedJobs(repo, raw.head_pipeline);
			// GitLab folds a log with these marks.
			return Promise.all(jobs.map(async ({ id, name, web_url }) => ({ name, url: web_url ?? null, log: await logOr(async () => plainLog((await api.text(`${at(repo)}/jobs/${id}/trace`)).replace(/section_(start|end):\d+:[^\r\n]*\r?/g, ""))) })));
		},

		async propose(target, { branch, base, title, body }) {
			checked(target, `${title}\n${body}`);
			const list = `${at(target.slug)}/merge_requests`;
			const found = await api<readonly RawMerge[]>("GET", `${list}?state=opened&source_branch=${encodeURIComponent(branch)}`);
			// A fork may have a branch of the same name.
			const open = found.find((raw) => raw.source_project_id === raw.target_project_id);
			const description = bodyOf(body);
			if (open && open.description !== description) await api("PUT", `${list}/${open.iid}`, { description });
			const raw = open ?? (await api<RawMerge>("POST", list, { source_branch: branch, target_branch: base, title: `Draft: ${undraft(title)}`, description }));
			return { number: raw.iid, url: raw.web_url };
		},

		async ready(target, number, body) {
			checked(target, body);
			const path = `${at(target.slug)}/merge_requests/${number}`;
			const { title } = await api<RawMerge>("GET", path);
			const { draft } = await api<RawMerge>("PUT", path, { title: undraft(title), description: bodyOf(body) });
			if (draft) throw new Error(`GitLab still has ${target.slug}!${number} as a draft`);
		},

		/** By their mark only: that a reviewer requests changes is not told with the comments. */
		async asked(repo, number) {
			const notes = await api<readonly RawNote[]>("GET", `${at(repo)}/merge_requests/${number}/notes?sort=desc&per_page=100`);
			const marked = notes.filter((note) => !note.system && isMarked(note.body)).reverse();
			const mayPush = new Map<number, boolean>();
			for (const { author } of marked) {
				if (mayPush.has(author.id)) continue;
				try {
					mayPush.set(author.id, (await api<{ access_level: number }>("GET", `${at(repo)}/members/all/${author.id}`)).access_level >= DEVELOPER);
				} catch (error) {
					if (error instanceof Unreachable) throw error;
					mayPush.set(author.id, false);
				}
			}
			return marked
				.filter(({ author }) => mayPush.get(author.id))
				.map(({ id, body, position }) => ({ id: `note:${id}`, text: `${position?.new_path ? `\`${position.new_path}${position.new_line === null ? "" : `:${position.new_line}`}\`: ` : ""}${unmarked(body)}` }))
				.filter(({ text }) => text !== "");
		},

		async mayPropose(repo) {
			const query = "query($path: ID!) { project(fullPath: $path) { userPermissions { pushCode createMergeRequestIn } } }";
			const { data } = await api<{ data: { project: { userPermissions: { pushCode: boolean; createMergeRequestIn: boolean } } | null } }>("POST", "graphql", { query, variables: { path: repo } });
			// GitLab does not tell a project that is missing from one that is hidden.
			if (!data.project) throw new Error(`there is no ${repo}, or you may not see it`);
			return data.project.userPermissions.pushCode && data.project.userPermissions.createMergeRequestIn;
		},
	};
}
