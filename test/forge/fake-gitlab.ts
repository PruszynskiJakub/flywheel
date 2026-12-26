import type { Exec, ExecResult } from "../../src/exec.ts";
import type { RawMerge, RawPipeline } from "../../src/forge/gitlab.ts";
import { git } from "../git/repos.ts";

interface Merge {
	/** With all its groups. */
	repo: string;
	number: number;
	title: string;
	body: string;
	branch: string;
	base: string;
	state: "opened" | "closed" | "merged";
}

const reply = (body: unknown): ExecResult => ({ code: 0, stdout: JSON.stringify(body), stderr: "", timedOut: false });
const http = (code: number, words: string): ExecResult => ({ code: 1, stdout: JSON.stringify({ message: words }), stderr: `glab: ${words} (HTTP ${code})\n`, timedOut: false });
/** As glab 1.132 prints what is no answer of GitLab. */
export const banner = (words: string): ExecResult => ({ code: 1, stdout: "", stderr: `          \n   ERROR  \n          \n  ${words}.          \n\n`, timedOut: false });

/** Behind `glab api`: merge requests in memory, their branches in real bare repos. */
export class FakeGitLab {
	readonly merges: Merge[] = [];
	readonly writes: string[] = [];
	readonly notes: string[] = [];
	readonly hosts = new Set<string>();
	/** What glab says in its banner instead of an answer. */
	down: string | null = null;
	pipeline: (sha: string) => RawPipeline | null = (sha) => ({ id: 1, sha, status: "success" });
	jobs: readonly { id: number; name: string; allow_failure: boolean }[] = [];
	/** Parents of the commits that GitLab made itself. */
	readonly parents = new Map<string, string[]>();
	may = true;

	constructor(readonly originOf: (slug: string) => string) {}

	exec: Exec = async ({ argv, stdin }) => {
		if (this.down !== null) return banner(this.down);
		if (argv[1] !== "api") return { code: 1, stdout: "", stderr: "not found", timedOut: false };
		this.hosts.add(argv[argv.indexOf("--hostname") + 1] as string);
		const at = argv.indexOf("--method");
		const method = argv[at + 1];
		const [path = "", query = ""] = (argv[at + 2] as string).split("?");
		const body = JSON.parse(stdin ?? "{}") as Record<string, string>;
		if (path === "graphql") return reply({ data: { project: { userPermissions: { pushCode: this.may, createMergeRequestIn: this.may } } } });
		const [, project = "", kind, id, more] = path.split("/");
		if (more === "notes") return reply(this.notes.map((body, i) => ({ id: i + 1, body, system: false, author: { id: 5 } })).reverse());
		if (kind === "members") return this.may ? reply({ access_level: 30 }) : http(404, "404 Not found");
		const repo = decodeURIComponent(project);
		if (kind === "pipelines") return reply(this.jobs);
		if (kind === "repository") return this.parents.has(more as string) ? reply({ parent_ids: this.parents.get(more as string) }) : http(404, "404 Commit Not Found");
		if (id === undefined && method === "GET") {
			const branch = new URLSearchParams(query).get("source_branch");
			return reply(await Promise.all(this.merges.filter((m) => m.repo === repo && m.state === "opened" && m.branch === branch).map((m) => this.raw(m))));
		}
		if (id === undefined) {
			if (this.merges.some((m) => m.repo === repo && m.state === "opened" && m.branch === body.source_branch)) return http(409, "Another open merge request already exists for this source branch");
			const made: Merge = { repo, number: this.merges.length + 3, title: body.title as string, body: body.description as string, branch: body.source_branch as string, base: body.target_branch as string, state: "opened" };
			this.merges.push(made);
			this.writes.push(`open ${made.number}`);
			return reply(await this.raw(made));
		}
		const found = this.merges.find((m) => m.repo === repo && m.number === Number(id));
		if (!found) return http(404, "404 Not found");
		if (method === "PUT") {
			found.title = body.title ?? found.title;
			found.body = body.description ?? found.body;
			this.writes.push(`edit ${found.number}`);
		}
		return reply(await this.raw(found));
	};

	private async raw({ repo, number, title, body, branch, base, state }: Merge): Promise<RawMerge> {
		const origin = this.originOf(repo);
		const sha = await git(origin, "rev-parse", `refs/heads/${branch}`);
		const fits = state !== "opened" || (await git.ask(origin, "merge-tree", "--write-tree", "--name-only", base, sha));
		const draft = /^draft:/i.test(title);
		return {
			iid: number,
			web_url: `https://gitlab.acme.test/${repo}/-/merge_requests/${number}`,
			title,
			description: body,
			state,
			draft,
			sha,
			source_project_id: 1,
			target_project_id: 1,
			has_conflicts: !fits,
			merge_status: fits ? "can_be_merged" : "cannot_be_merged",
			// The draft is told before a conflict.
			detailed_merge_status: draft ? "draft_status" : fits ? "mergeable" : "conflict",
			head_pipeline: this.pipeline(sha),
		};
	}
}
