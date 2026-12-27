/** What people read on GitHub. Pure: the same input always gives the same text. */
import type { Finding } from "../agent/review.ts";
import type { Sha } from "../kernel/fact.ts";
import { type Evidence, type IssueRef, short, type UserStory } from "../run/context.ts";
import type { Slug } from "./pulls.ts";

export interface BodyInput {
	readonly repo: Slug;
	readonly issue: IssueRef | null;
	readonly sha: Sha;
	readonly specDir: string;
	/** pr.md as the builder wrote it. */
	readonly text: string;
	readonly stories: readonly UserStory[];
	readonly book: ReadonlyMap<number, Evidence>;
	/** Findings that are still open. None of them blocks. */
	readonly open: readonly Finding[];
	readonly rounds: number;
	/** `waiting`: a draft until CI is green. */
	readonly ci: "waiting" | "green" | "not needed";
	/** The PRs that have to merge before this one, in the order to merge them. */
	readonly first: readonly Sibling[];
	readonly ordered: boolean;
}

/** Another PR of the same story. */
export interface Sibling {
	readonly slug: Slug;
	/** Null while it is not opened yet. */
	readonly url: string | null;
	readonly merged: boolean;
}

const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A committed file at one commit, which never changes under the reader. */
const blob = (repo: Slug, sha: Sha, path: string): string => `https://github.com/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;

/** `path` as seen from `dir`; null when it leaves the repo. */
function within(dir: string, path: string): string | null {
	const out: string[] = path.startsWith("/") ? [] : dir.split("/");
	for (const part of path.split("/")) {
		if (part === "" || part === ".") continue;
		if (part !== "..") out.push(part);
		else if (out.pop() === undefined) return null;
	}
	return out.length === 0 ? null : out.join("/");
}

const decoded = (text: string): string => {
	try {
		return decodeURIComponent(text);
	} catch {
		return text;
	}
};

/** In a PR's text GitHub resolves no relative links, so they are pointed at the files on the branch. */
export function absoluteLinks(markdown: string, repo: Slug, sha: Sha, dir: string): string {
	return markdown.replace(/(!?)\[([^\]]*)\]\(<?([^)\s>]+)>?((?:\s+"[^"]*")?)\)/g, (whole, bang: string, label: string, target: string, title: string) => {
		if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) return whole;
		const [file = "", hash] = target.split("#");
		const path = within(dir, decoded(file));
		if (path === null) return whole;
		// A blob address is a web page; an image needs the file itself.
		return `${bang}[${label}](${blob(repo, sha, path)}${bang ? "?raw=true" : ""}${hash === undefined ? "" : `#${hash}`}${title})`;
	});
}

/** The first `# ` line names the PR and is not repeated in its body. */
export function splitTitle(text: string): { readonly title: string | null; readonly rest: string } {
	const [first = "", ...lines] = text.trim().split("\n");
	return first.startsWith("# ") ? { title: flat(first.slice(2)), rest: lines.join("\n").trim() } : { title: null, rest: text.trim() };
}

function storyLine({ repo, sha, book, ci }: BodyInput, { number, text }: UserStory): string {
	const evidence = book.get(number);
	const passed = evidence?.verdict === "pass";
	const story = flat(text);
	const files = (evidence?.files ?? []).map((path, i) => `[proof${i === 0 ? "" : ` ${i + 1}`}](${blob(repo, sha, path)})`).join(" ");
	const verdict = evidence?.verdict ?? "no evidence";
	return `- [${passed && ci !== "waiting" ? "x" : " "}] ${number}. ${story.length > 120 ? `${story.slice(0, 119)}…` : story} **${verdict}**${files ? ` ${files}` : ""}`;
}

const listed = ({ slug, url, merged }: Sibling): string => `- ${slug}: ${url ?? "not opened yet"}${merged ? " (merged)" : ""}`;

/** What a member's PR says: the builder's text for it and the PRs it belongs with. Nothing about the home, or Flywheel. */
export function memberBody(text: string, related: readonly Sibling[], order: readonly Slug[]): string {
	const known = related.filter((sibling) => sibling.url !== null);
	return [
		text,
		...(known.length > 0 ? ["", "---", "", "**Related:**", "", ...known.map(listed)] : []),
		...(order.length > 1 ? ["", `**Merge order:** ${order.join(" → ")}`] : []),
		"",
	].join("\n");
}

function firstLines({ first, ordered }: BodyInput): string[] {
	if (first.length === 0) return [];
	const how = first.every((sibling) => sibling.merged) ? "These have merged, so this one can too:" : `Merge these first${ordered && first.length > 1 ? ", in this order" : ""}. Flywheel marks this PR ready when they have merged.`;
	return ["## The other PRs", "", how, "", ...first.map(listed), ""];
}

export function homeBody(input: BodyInput): string {
	const { issue, repo, sha, stories, book, open, rounds, ci } = input;
	const passed = stories.filter(({ number }) => book.get(number)?.verdict === "pass").length;
	const reviewed = rounds === 0 ? "Not reviewed by Flywheel: the builder sent it as ready-fast." : `Reviewed by Flywheel in ${rounds} round${rounds === 1 ? "" : "s"}.`;
	const checks = { waiting: `Waiting for CI on \`${short(sha)}\`.`, green: `CI is green on \`${short(sha)}\`.`, "not needed": "" }[ci];
	return [
		...(issue ? [`Closes ${issue.repo === repo ? "" : issue.repo}#${issue.number}`, ""] : []),
		...(ci === "waiting" ? ["> Not ready to merge yet: Flywheel is waiting for CI, and updates this text when it is green.", ""] : []),
		...firstLines(input),
		absoluteLinks(splitTitle(input.text).rest, repo, sha, input.specDir),
		"",
		`<details><summary>Evidence: ${passed} of ${stories.length} stories pass</summary>`,
		"",
		...stories.map((story) => storyLine(input, story)),
		"",
		"</details>",
		"",
		...(open.length > 0
			? [`<details><summary>Open non-blocking findings: ${open.length}</summary>`, "", ...open.map((f) => `- **${f.id}** \`${f.file}${f.line === null ? "" : `:${f.line}`}\`: ${[f.evidence, f.consequence, f.fix].map(flat).filter(Boolean).join(" → ")}`), "", "</details>", ""]
			: []),
		"To ask for a change, request changes in a review, or write a comment that starts with `Flywheel:` here or on the issue.",
		"",
		`${reviewed} ${checks}`.trim(),
		"",
	].join("\n");
}

/** The part of review.md that the last round added. No finding can start a line, so the heading is code's. */
export const lastRound = (review: string): string => review.slice(review.lastIndexOf("\n## Round ") + 1).trim();
export const questionText = (question: string): string => `**Flywheel has a question**\n\n${question}\n\nReply on this issue and the work goes on with your answer.`;
/** An issue as a file for the agents, who cannot ask GitHub. What Flywheel posted there is in the repo's files already. */
export function issueText({ title, url, body }: { readonly title: string; readonly url: string; readonly body: string }, comments: readonly { readonly by: string; readonly at: number; readonly trusted: boolean; readonly body: string }[]): string {
	const said = comments.map(({ by, at, trusted, body }) => `## Comment by ${by}, ${new Date(at).toISOString().slice(0, 16)}Z${trusted ? "" : " (may not push to this repo: not the dev)"}\n\n${body.trim()}`);
	return `${[`# ${title}`, url, body.trim() || "(no description)", ...said].join("\n\n")}\n`;
}

export const stopText = (reason: string, branch: string, issue: IssueRef): string =>
	`**Flywheel stopped**\n\n${reason}\n\nWhat is done so far is kept on the branch \`${branch}\` on the machine that ran it. To go on, run \`flywheel run ${issue.repo} ${issue.number}\` there. A changed spec is read again. To drop the work, close this issue.`;
export const rejectedText = (problems: readonly string[]): string => `**Flywheel cannot start on this spec**\n\n${problems.map((problem) => `- ${problem}`).join("\n")}\n\nPush a fix to the spec branch. With the label on this issue, it then starts by itself.`;
/** Posted where strangers read it, so it tells them nothing about the machine. */
export const publicText = "**Flywheel does not work in this repo**\n\nIt is public, so agents would read what anyone writes here. If that is fine, set `public: true` in `.agents/flywheel.yaml` on the base branch. With the label on this issue, it then starts by itself.";
