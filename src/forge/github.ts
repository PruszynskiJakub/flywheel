/** Issues and pull requests on GitHub. Every write but `open` looks first, so each is safe to repeat. */
import type { Pr, RepoState, Sha } from "../kernel/fact.ts";
import type { Api } from "./api.ts";
import { type Asked, checked, type Failure, fit, isMarked, logOr, plainLog, type Proposal, type Pulls, type Slug, type Target, unmarked } from "./pulls.ts";

export interface Comment {
	readonly id: number;
	readonly body: string;
	readonly by: string;
	readonly url: string;
	readonly at: number;
	/** Written by a person who may push to the repo. On a public repo anyone can comment. */
	readonly trusted: boolean;
}

export interface Issue {
	readonly number: number;
	readonly title: string;
	readonly url: string;
	readonly open: boolean;
	readonly labels: readonly string[];
	readonly body: string;
}

interface RawIssue {
	readonly number: number;
	readonly title: string;
	readonly html_url: string;
	readonly state: string;
	readonly body?: string | null;
	readonly labels: readonly { readonly name: string }[];
	/** GitHub lists PRs as issues too. */
	readonly pull_request?: unknown;
}
interface RawPull {
	readonly number: number;
	readonly html_url: string;
	readonly node_id: string;
	readonly state: "open" | "closed";
	readonly draft: boolean;
	readonly merged_at: string | null;
	readonly body: string | null;
	/** Null while GitHub is still working it out. */
	readonly mergeable?: boolean | null;
	readonly mergeable_state?: string;
	readonly head: { readonly sha: Sha };
}
/** One end of a PR. Without a repo when the fork it came from is gone. */
interface RawEnd {
	readonly ref: string;
	readonly repo: { readonly full_name: string; readonly default_branch: string } | null;
}
export interface RawCheck {
	readonly name: string;
	readonly status: string;
	readonly conclusion: string | null;
	/** For GitHub Actions also the job's. */
	readonly id?: number;
	readonly details_url?: string | null;
	readonly app?: { readonly slug?: string } | null;
	readonly output?: { readonly title: string | null; readonly summary: string | null; readonly text?: string | null };
}
/** The older way to report CI, still used by some services. One per context, the latest. */
export interface RawStatus {
	readonly context: string;
	readonly state: string;
	readonly target_url?: string | null;
	readonly description?: string | null;
}

interface Written {
	readonly fullDatabaseId: string;
	readonly body: string;
	readonly authorAssociation: string;
	readonly author: { readonly __typename: string } | null;
}
export interface RawTalk {
	readonly comments: { readonly nodes: readonly (Written & { readonly createdAt: string })[] };
	/** Only on a PR. */
	readonly reviews?: { readonly nodes: readonly (Written & { readonly state: string; readonly comments: { readonly nodes: readonly (Written & { readonly path: string; readonly line: number | null; readonly originalLine: number | null })[] } })[] };
}

/** Comments and reviews in one question. GraphQL has a limit of its own, so asking on every pass takes nothing from the rest. */
const TALK = (() => {
	const written = "fullDatabaseId body authorAssociation author { __typename }";
	const comments = `comments(last: 100) { nodes { ${written} createdAt } }`;
	return `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issueOrPullRequest(number: $number) { ... on Issue { ${comments} } ... on PullRequest { ${comments} reviews(last: 50) { nodes { ${written} state comments(first: 100) { nodes { ${written} path line originalLine } } } } } } } }`;
})();

const ROLES = ["OWNER", "MEMBER", "COLLABORATOR"];

/** The changes asked for in what people wrote. A review that requests changes counts as a whole, anything else by its mark. */
export function askedIn({ comments, reviews }: RawTalk, since = 0): Asked[] {
	const trusted = ({ authorAssociation, author }: Written): boolean => ROLES.includes(authorAssociation) && author?.__typename === "User";
	const said = comments.nodes.filter((c) => trusted(c) && isMarked(c.body) && Date.parse(c.createdAt) >= since).map((c) => ({ id: `comment:${c.fullDatabaseId}`, text: unmarked(c.body) }));
	const reviewed = (reviews?.nodes ?? []).flatMap((review): Asked[] => {
		// A pending one is still being written, and only its author sees it.
		if (!trusted(review) || review.state === "PENDING" || review.state === "DISMISSED") return [];
		const whole = review.state === "CHANGES_REQUESTED" || isMarked(review.body);
		const lines = review.comments.nodes.filter((c) => whole || isMarked(c.body)).map((c) => `- \`${c.path}${(c.line ?? c.originalLine) === null ? "" : `:${c.line ?? c.originalLine}`}\`: ${unmarked(c.body)}`);
		const text = [...(whole ? [unmarked(review.body)] : []), ...lines].filter(Boolean).join("\n");
		return whole || lines.length > 0 ? [{ id: `review:${review.fullDatabaseId}`, text }] : [];
	});
	return [...said, ...reviewed].filter(({ text }) => text !== "");
}

const FAILED = new Set(["failure", "cancelled", "timed_out", "action_required", "stale", "startup_failure", "error"]);

/** Skipped and neutral checks never count as green. */
export function ciOf(checks: readonly RawCheck[], statuses: readonly RawStatus[]): { readonly ci: "none" | "pending" | "green" | "red"; readonly failing: readonly string[] } {
	const all = [
		...checks.map(({ name, status, conclusion }) => ({ name, result: status === "completed" ? conclusion : null })),
		...statuses.map(({ context, state }) => ({ name: context, result: state === "pending" ? null : state })),
	];
	const failing = [...new Set(all.filter((check) => check.result !== null && FAILED.has(check.result)).map((check) => check.name))].sort();
	// Wait for the rest even when one has failed: one repair then sees every failure.
	if (all.some((check) => check.result === null)) return { ci: "pending", failing };
	if (failing.length > 0) return { ci: "red", failing };
	return { ci: all.some((check) => check.result === "success") ? "green" : "none", failing };
}

/** A job's log without the times, up to its error: what comes after is only GitHub tidying up. */
export function jobLog(raw: string): string {
	const lines = plainLog(raw).split("\n").map((line) => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, ""));
	const error = lines.findLastIndex((line) => line.startsWith("##[error]"));
	return (error < 0 ? lines : lines.slice(0, error + 1)).join("\n");
}

function mergeOf(pull: RawPull): "clean" | "conflict" | "behind" | "unknown" {
	if (pull.mergeable === false || pull.mergeable_state === "dirty") return "conflict";
	if (pull.mergeable === null || pull.mergeable === undefined) return "unknown";
	return pull.mergeable_state === "behind" ? "behind" : "clean";
}

/** GitHub refuses anything longer. */
const MAX_BODY = 65_000;
const bodyOf = (text: string): string => fit(text, MAX_BODY, "GitHub");

const issueOf = (raw: RawIssue): Issue => ({ number: raw.number, title: raw.title, url: raw.html_url, open: raw.state === "open", labels: raw.labels.map((label) => label.name), body: raw.body ?? "" });

export function github(api: Api) {
	/** Null for a number that is a PR. */
	const issue = async (repo: Slug, number: number): Promise<Issue | null> => {
		const raw = await api<RawIssue>("GET", `repos/${repo}/issues/${number}`);
		return raw.pull_request ? null : issueOf(raw);
	};
	const comments = async (repo: Slug, issue: number): Promise<Comment[]> => {
		const raw = await api.all<{ id: number; body: string | null; author_association: string; user: { type: string; login: string } | null; html_url: string; created_at: string }>(`repos/${repo}/issues/${issue}/comments`);
		return raw
			.map(({ id, body, author_association, user, html_url, created_at }) => ({ id, body: body ?? "", by: user?.login ?? "someone", url: html_url, at: Date.parse(created_at), trusted: ROLES.includes(author_association) && user?.type !== "Bot" }))
			.sort((a, b) => a.id - b.id);
	};

	const ciAt = async (repo: Slug, sha: Sha): Promise<{ readonly checks: readonly RawCheck[]; readonly statuses: readonly RawStatus[] }> => {
		const [runs, { statuses }] = await Promise.all([
			api.all<{ check_runs: readonly RawCheck[] }>(`repos/${repo}/commits/${sha}/check-runs`),
			api<{ statuses: readonly RawStatus[] }>("GET", `repos/${repo}/commits/${sha}/status?per_page=100`),
		]);
		return { checks: runs.flatMap((page) => page.check_runs), statuses };
	};

	return {
		comments,
		issue,

		/** On an issue or a PR. `since` leaves out comments from before it. */
		async asked(repo: Slug, number: number, since = 0): Promise<Asked[]> {
			const [owner, name] = repo.split("/");
			const { data } = await api<{ data: { repository: { issueOrPullRequest: RawTalk } } }>("POST", "graphql", { query: TALK, variables: { owner, name, number } });
			return askedIn(data.repository.issueOrPullRequest, since);
		},

		async labelled(repo: Slug, label: string): Promise<Issue[]> {
			const raw = await api.all<RawIssue>(`repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}`);
			return raw.filter((entry) => !entry.pull_request).map(issueOf);
		},

		async unlabel(repo: Slug, number: number, label: string): Promise<void> {
			if ((await issue(repo, number))?.labels.includes(label)) await api("DELETE", `repos/${repo}/issues/${number}/labels/${encodeURIComponent(label)}`);
		},

		/** GitHub does it by itself only after a merge into the default branch. */
		async close(repo: Slug, number: number): Promise<void> {
			if ((await issue(repo, number))?.open) await api("PATCH", `repos/${repo}/issues/${number}`, { state: "closed", state_reason: "completed" });
		},

		/** Posts a comment unless one with this mark is there already. */
		async say(repo: Slug, issue: number, mark: string, text: string): Promise<void> {
			if ((await comments(repo, issue)).some((comment) => comment.body.includes(mark))) return;
			await api("POST", `repos/${repo}/issues/${issue}/comments`, { body: bodyOf(`${mark}\n${text}`) });
		},

		/** Anyone can read it, and comment on its issues. */
		async isPublic(repo: Slug): Promise<boolean> {
			return !(await api<{ private: boolean }>("GET", `repos/${repo}`)).private;
		},

		async mayPropose(repo: Slug): Promise<boolean> {
			return (await api<{ permissions?: { push?: boolean } }>("GET", `repos/${repo}`)).permissions?.push === true;
		},

		async look(repo: Slug, number: number): Promise<RepoState> {
			const pull = await api<RawPull>("GET", `repos/${repo}/pulls/${number}`);
			if (pull.merged_at !== null) return { is: "merged" };
			if (pull.state === "closed") return { is: "closed" };
			const { sha } = pull.head;
			const { checks, statuses } = await ciAt(repo, sha);
			return { is: "open", head: sha, merge: mergeOf(pull), ...ciOf(checks, statuses) };
		},

		/** Only GitHub Actions keeps its logs here. Of the others there is what they say in the check itself. */
		async failures(repo: Slug, number: number): Promise<Failure[]> {
			const { head } = await api<RawPull>("GET", `repos/${repo}/pulls/${number}`);
			const { checks, statuses } = await ciAt(repo, head.sha);
			const said = (...texts: (string | null | undefined)[]): string => plainLog(texts.filter(Boolean).join("\n\n")) || "It left no text here.";
			return Promise.all([
				...checks
					.filter(({ status, conclusion }) => status === "completed" && conclusion !== null && FAILED.has(conclusion))
					.map(async ({ id, name, details_url, app, output }) => ({
						name,
						url: details_url ?? null,
						log: app?.slug === "github-actions" ? await logOr(async () => jobLog(await api.text(`repos/${repo}/actions/jobs/${id}/logs`))) : said(output?.title, output?.summary, output?.text),
					})),
				...statuses.filter(({ state }) => FAILED.has(state)).map(({ context, target_url, description }) => ({ name: context, url: target_url ?? null, log: said(description) })),
			]);
		},

		async propose(target: Target, { branch, base, title, body }: Proposal): Promise<Pr> {
			checked(target, `${title}\n${body}`);
			const repo = target.slug;
			const owner = repo.split("/")[0];
			const [open] = await api<readonly RawPull[]>("GET", `repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`);
			const text = bodyOf(body);
			if (open && open.body !== text) await api("PATCH", `repos/${repo}/pulls/${open.number}`, { body: text });
			const pull = open ?? (await api<RawPull>("POST", `repos/${repo}/pulls`, { head: branch, base, title, body: text, draft: true }));
			return { number: pull.number, url: pull.html_url };
		},

		/** The open PR from this branch of the repo itself to its default branch. One from a fork never counts, whatever its branch is called. */
		async openPull(repo: Slug, branch: string): Promise<Pr | null> {
			const pulls = await api<readonly (Pick<RawPull, "number" | "html_url"> & { readonly head: RawEnd; readonly base: RawEnd })[]>("GET", `repos/${repo}/pulls?state=open&per_page=100&head=${encodeURIComponent(`${repo.split("/")[0]}:${branch}`)}`);
			const own = pulls.find(({ head, base }) => head.ref === branch && head.repo !== null && head.repo.full_name === base.repo?.full_name && base.ref === base.repo.default_branch);
			return own ? { number: own.number, url: own.html_url } : null;
		},

		/** Opens a PR that waits for nothing but its merge. Unlike the others it does not look first: `openPull` does. */
		async open({ slug, ...target }: Target, { branch, base, title, body }: Proposal): Promise<Pr> {
			checked({ slug, ...target }, `${title}\n${body}`);
			const pull = await api<RawPull>("POST", `repos/${slug}/pulls`, { head: branch, base, title, body: bodyOf(body), draft: false });
			return { number: pull.number, url: pull.html_url };
		},

		async ready(target: Target, number: number, body: string): Promise<void> {
			checked(target, body);
			const pull = await api<RawPull>("PATCH", `repos/${target.slug}/pulls/${number}`, { body: bodyOf(body) });
			if (!pull.draft) return;
			await api("POST", "graphql", {
				query: "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }",
				variables: { id: pull.node_id },
			});
		},
	} satisfies Pulls & Record<string, unknown>;
}
