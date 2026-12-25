/** What Flywheel needs of any place that takes PRs. */
import type { Pr, RepoState } from "../kernel/fact.ts";
import { secretsIn } from "../secrets.ts";
import { textCrossings, type Wall } from "../wall.ts";

/** `owner/name`; on GitLab there may be groups in between. */
export type Slug = string;

/** A repo that gets a PR, and what the PR must not give away. */
export interface Target {
	readonly slug: Slug;
	/** The GitLab it is on. Null: GitHub. */
	readonly gitlab: string | null;
	readonly wall: Wall | null;
}

/** A change a person asked for. `id` is the same each time it is read. */
export interface Asked {
	readonly id: string;
	readonly text: string;
}

/** How a comment asks for a change. A review that requests changes needs no mark. */
const MARK = /^\s*flywheel:[ \t]*/i;
export const isMarked = (text: string): boolean => MARK.test(text);
export const unmarked = (text: string): string => text.replace(MARK, "").trim();

export interface Proposal {
	readonly branch: string;
	readonly base: string;
	readonly title: string;
	readonly body: string;
}

/** Every write looks first, so each is safe to repeat. */
export interface Pulls {
	look(repo: Slug, number: number): Promise<RepoState>;
	/** The branch's open PR gets this body; when there is none, a draft is opened. */
	propose(target: Target, proposal: Proposal): Promise<Pr>;
	/** Gives the PR its last body and takes it out of draft. */
	ready(target: Target, number: number, body: string): Promise<void>;
	/** The changes that people who may push to the repo have asked for on the PR. */
	asked(repo: Slug, number: number): Promise<Asked[]>;
	/** Whether the dev may push a branch and open a PR. */
	mayPropose(repo: Slug): Promise<boolean>;
}

/** Every text for a PR goes through here before it is sent. */
export function checked({ slug, wall }: Target, text: string): void {
	const kinds = secretsIn(text);
	if (kinds.length > 0) throw new Error(`the PR text for ${slug} was not sent, because it holds ${kinds.join(" and ")}`);
	const problems = wall ? textCrossings(text, wall) : [];
	if (problems.length > 0) throw new Error(`the PR text for ${slug} was not sent, because it would give the home away: it ${problems.join(", ")}`);
}

export function fit(body: string, max: number, where: string): string {
	const cut = `\n\n_Cut here: too long for ${where}._`;
	return body.length <= max ? body : `${body.slice(0, max - cut.length)}${cut}`;
}
