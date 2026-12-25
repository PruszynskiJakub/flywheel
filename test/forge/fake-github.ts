import type { Exec, ExecResult } from "../../src/exec.ts";
import type { RawCheck, RawStatus } from "../../src/forge/github.ts";
import { git } from "../git/repos.ts";

interface Pull {
	/** `owner/name` */
	repo: string;
	number: number;
	title: string;
	body: string;
	branch: string;
	base: string;
	draft: boolean;
	state: "open" | "closed";
	merged: boolean;
}
type Remark = { issue: number; id: number; body: string; author_association: string; user: { type: string } };

const reply = (body: unknown): ExecResult => ({ code: 0, stdout: JSON.stringify(body), stderr: "", timedOut: false });
const http = (code: number, words: string, errors: string[] = []): ExecResult => ({ code: 1, stdout: JSON.stringify({ message: words, errors: errors.map((message) => ({ message })) }), stderr: `gh: ${words} (HTTP ${code})`, timedOut: false });

/** Behind `gh api`: issues and PRs in memory, their branches in real bare repos. */
export class FakeGitHub {
	readonly comments: Remark[] = [];
	readonly pulls: Pull[] = [];
	readonly issues = new Map<number, { title: string; state: "open" | "closed"; labels: string[] }>();
	/** Writes that changed something, in order. */
	readonly writes: string[] = [];
	/** Issues whose label went, and which GitHub still lists for a moment. */
	readonly stale = new Set<number>();
	/** What gh says on stderr instead of an answer. */
	down: string | null = null;
	/** Each write is carried out, and its first answer never arrives. */
	losesReplies = false;
	checks: (sha: string) => Promise<readonly RawCheck[]> = async () => [{ name: "test", status: "completed", conclusion: "success" }];
	statuses: readonly RawStatus[] = [];
	private readonly lost = new Set<string>();

	/** `originOf` gives the bare repo behind `owner/name`. */
	constructor(readonly originOf: (slug: string) => string) {}

	person(body: string, author_association = "OWNER", type = "User", issue = 7): void {
		this.comments.push({ issue, id: this.comments.length + 1, body, author_association, user: { type } });
	}

	exec: Exec = async ({ argv, stdin }) => {
		if (this.down !== null) return { code: 1, stdout: "", stderr: this.down, timedOut: false };
		const args = argv.slice(2);
		const paged = args.includes("--paginate");
		const method = args[args.indexOf("--method") + 1] as string;
		const [path = "", query = ""] = (paged ? args.at(-1) : args[args.indexOf("--method") + 2])?.split("?") ?? [];
		if (paged) return reply([await this.get(path, query)]);
		if (method === "GET") {
			const found = await this.get(path, query);
			return found === null ? http(404, "Not Found") : reply(found);
		}
		const result = await this.write(method, path, JSON.parse(stdin ?? "{}"));
		const key = `${method} ${path} ${stdin}`;
		if (this.losesReplies && result.code === 0 && !this.lost.has(key)) {
			this.lost.add(key);
			return { code: 137, stdout: "", stderr: "", timedOut: true };
		}
		return result;
	};

	private async raw(slug: string, pull: Pull, whole = true) {
		const origin = this.originOf(slug);
		const sha = await git(origin, "rev-parse", `refs/heads/${pull.branch}`);
		const { number, body, draft, state, merged } = pull;
		const base = { number, html_url: `https://github.com/${slug}/pull/${number}`, node_id: `PR_${number}`, body, draft, state, merged_at: merged ? "2026-01-01" : null, head: { sha } };
		if (!whole) return base;
		const mergeable = await git.ask(origin, "merge-tree", "--write-tree", "--name-only", pull.base, sha);
		return { ...base, mergeable, mergeable_state: mergeable ? "clean" : "dirty" };
	}

	private async get(path: string, query: string): Promise<unknown> {
		const [, owner, name, kind, id, more] = path.split("/");
		const slug = `${owner}/${name}`;
		if (kind === "issues" && more === "comments") return this.comments.filter((comment) => comment.issue === Number(id));
		const shown = (number: number) => {
			const issue = this.issues.get(number);
			return issue ? { number, title: issue.title, html_url: `https://github.com/${slug}/issues/${number}`, state: issue.state, labels: issue.labels.map((label) => ({ name: label })) } : null;
		};
		if (kind === "issues" && id !== undefined) return shown(Number(id));
		if (kind === "issues") {
			const label = new URLSearchParams(query).get("labels") as string;
			return [...this.issues].filter(([number, issue]) => this.stale.has(number) || (issue.state === "open" && issue.labels.includes(label))).map(([number]) => shown(number));
		}
		if (kind === "commits" && more === "check-runs") return { check_runs: await this.checks(id as string) };
		if (kind === "commits" && more === "status") return { statuses: this.statuses };
		if (kind !== "pulls") return null;
		if (id === undefined) {
			const head = new URLSearchParams(query).get("head");
			return Promise.all(this.pulls.filter((p) => p.repo === slug && p.state === "open" && head === `${owner}:${p.branch}`).map((p) => this.raw(slug, p, false)));
		}
		const pull = this.pulls.find((p) => p.repo === slug && p.number === Number(id));
		return pull ? this.raw(slug, pull) : null;
	}

	private async write(method: string, path: string, body: Record<string, unknown>): Promise<ExecResult> {
		const [, owner, name, kind, id, , label] = path.split("/");
		const slug = `${owner}/${name}`;
		if (path === "graphql") {
			const pull = this.pulls.find((p) => `PR_${p.number}` === (body.variables as { id: string }).id);
			if (!pull) return http(404, "Not Found");
			pull.draft = false;
			this.writes.push(`ready ${pull.number}`);
			return reply({});
		}
		if (method === "DELETE") {
			const issue = this.issues.get(Number(id));
			if (!issue?.labels.includes(label as string)) return http(404, "Label does not exist");
			issue.labels = issue.labels.filter((name) => name !== label);
			this.writes.push(`unlabel ${id}`);
			return reply([]);
		}
		if (kind === "issues") {
			this.person(body.body as string, "OWNER", "User", Number(id));
			this.writes.push("comment");
			return reply({});
		}
		if (method === "PATCH") {
			const pull = this.pulls.find((p) => p.repo === slug && p.number === Number(id));
			if (!pull) return http(404, "Not Found");
			pull.body = body.body as string;
			this.writes.push(`body ${pull.number}`);
			return reply(await this.raw(slug, pull));
		}
		if (this.pulls.some((p) => p.repo === slug && p.state === "open" && p.branch === body.head)) return http(422, "Validation Failed", [`A pull request already exists for ${owner}:${body.head}.`]);
		const { title, base, draft } = body as unknown as Pull;
		const pull: Pull = { repo: slug, number: this.pulls.length + 10, title, body: body.body as string, branch: body.head as string, base, draft, state: "open", merged: false };
		this.pulls.push(pull);
		this.writes.push(`open ${pull.number}`);
		return reply(await this.raw(slug, pull));
	}
}
