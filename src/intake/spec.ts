import type { UserStory } from "../run/context.ts";
import type { RepoName, RepoPlan } from "../kernel/fact.ts";
import { HOME, type Member } from "./config.ts";
import type { Checked } from "./shape.ts";

export const SPEC_BRANCH = "spec/";
export const SPECS = ".agents/specs";

const SECTIONS = ["Problem Statement", "Solution", "User Stories", "Implementation Decisions", "Testing Decisions", "Out of Scope", "Further Notes", "Open unknowns"];

/** The text under each `## ` heading, by its name in lower case. Headings inside a code block are text. */
function sectionsOf(text: string): ReadonlyMap<string, string> {
	const out = new Map<string, string>();
	let name: string | null = null;
	let fenced = false;
	for (const line of text.split("\n")) {
		if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
		const heading = fenced ? null : /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line);
		if (heading) {
			name = heading[1] === "##" ? (heading[2] as string).toLowerCase() : null;
			if (name !== null && !out.has(name)) out.set(name, "");
		} else if (name !== null) out.set(name, `${out.get(name)}${line}\n`);
	}
	return out;
}

/** Nothing but blanks, comments, "none", "n/a" or a dash. */
const isEmpty = (text: string): boolean =>
	text
		.replace(/<!--[\s\S]*?-->/g, "")
		.split("\n")
		.every((line) => /^(none|n\/a|-)?$/i.test(line.trim().replace(/^[-*]\s+/, "").replace(/\.$/, "").trim()));

/** Numbered items at the margin. The lines that belong to one are joined; a list inside it is not a story. */
export function storiesOf(section: string): UserStory[] {
	const out: { number: number; text: string }[] = [];
	let open = false;
	for (const line of section.split("\n")) {
		const item = /^ {0,3}(\d+)[.)]\s+(.*)$/.exec(line);
		if (item) {
			out.push({ number: Number(item[1]), text: (item[2] as string).trim() });
			open = true;
		} else if (line.trim() === "") open = false;
		else if (open) (out.at(-1) as { text: string }).text += ` ${line.trim()}`;
	}
	return out;
}

/** The other repos of a story, and the order in which people merge their PRs. */
export interface Uses {
	readonly repos: readonly { readonly name: RepoName; readonly access: RepoPlan["access"] }[];
	readonly order: readonly RepoName[];
}

const REPOS = `such as:\n\n  \`\`\`\n  - \`api\`: changes\n  - \`guide\`: reads\n  Merge order: \`api\`, \`app\`\n  \`\`\`\n\n  `;

/** `Repos`: a line for each repo, and when the order matters one line for that. */
function usesOf(section: string | undefined, members: readonly Member[]): { readonly uses: Uses; readonly problems: readonly string[] } {
	const known = members.map((member) => `\`${member.name}\``).join(", ");
	const none = { repos: [], order: [] };
	if (section === undefined) return { uses: none, problems: [`The section \`## Repos\` is missing. It says what the story does with each repo (${known}), ${REPOS}`.trim()] };
	const problems: string[] = [];
	const repos: { name: RepoName; access: RepoPlan["access"] }[] = [];
	let order: string[] = [];
	for (const line of section.split("\n")) {
		const item = /^\s*[-*]\s+`?([\w-]+)`?\s*:\s*(.*?)\.?\s*$/.exec(line);
		const merge = /^\s*(?:[-*]\s+)?\**merge order\**\s*:\**\s*(.+)$/i.exec(line);
		if (merge) order = (merge[1] as string).split(/,|→|->|\bthen\b/).map((name) => name.replace(/[`.*\s]/g, "")).filter(Boolean);
		else if (item) {
			const [name, what] = [item[1] as string, (item[2] as string).toLowerCase()];
			// The home always changes: the spec itself goes there.
			if (name === HOME) continue;
			const member = members.find((m) => m.name === name);
			const access = /^(changes|reads)\b/.exec(what)?.[1] as RepoPlan["access"] | undefined;
			if (!member) problems.push(`\`Repos\` names \`${name}\`, which is not a member of this home (${known}).`);
			else if (!access) problems.push(`\`Repos\` must say \`changes\` or \`reads\` for \`${name}\`.`);
			else if (member.reference && access === "changes") problems.push(`\`${name}\` is a reference: a story can only read it.`);
			else if (repos.some((repo) => repo.name === name)) problems.push(`\`Repos\` lists \`${name}\` twice.`);
			else repos.push({ name, access });
		}
	}
	const changed = repos.filter((repo) => repo.access === "changes").map((repo) => repo.name);
	if (changed.length === 0 && problems.length === 0) problems.push(`\`Repos\` has no repo that the story changes, ${REPOS}`.trim());
	if (order.length > 0 && problems.length === 0 && [...order].sort().join() !== [...changed].sort().join()) problems.push(`The merge order must name each repo that changes once: ${changed.map((name) => `\`${name}\``).join(", ")}.`);
	return { uses: { repos, order }, problems };
}

/** A story's repos: those that change in merge order, those it reads, and the home, whose PR waits for the others. */
export function plansOf({ repos, order }: Uses, members: readonly Member[], homeCi: boolean): RepoPlan[] {
	const changed = repos.filter((repo) => repo.access === "changes").map((repo) => repo.name);
	const sorted = order.length > 0 ? order : changed;
	const ciOf = (name: RepoName): boolean => members.find((member) => member.name === name)?.ci ?? true;
	return [
		...sorted.map((name): RepoPlan => ({ name, access: "changes", after: [], ci: ciOf(name) })),
		...repos.filter((repo) => repo.access === "reads").map(({ name }): RepoPlan => ({ name, access: "reads", after: [], ci: false })),
		{ name: HOME, access: "changes", after: sorted, ci: homeCi },
	];
}

/** Whether work may start on this spec: what it asks for, or everything that is wrong with it. */
export function checkSpec(text: string, members: readonly Member[] = []): Checked<Uses & { readonly stories: readonly UserStory[] }> {
	const sections = sectionsOf(text);
	const problems = SECTIONS.filter((name) => !sections.has(name.toLowerCase())).map((name) => `The section \`## ${name}\` is missing.`);
	const has = (name: string, test: (body: string) => string | null): void => {
		const body = sections.get(name);
		const problem = body === undefined ? null : test(body);
		if (problem !== null) problems.push(problem);
	};
	const stories = storiesOf(sections.get("user stories") ?? "");
	has("open unknowns", (body) => (isEmpty(body) ? null : "`Open unknowns` must be empty: settle them first."));
	has("user stories", () => {
		if (stories.length === 0) return "`User Stories` has no numbered stories (`1. As a …`).";
		return stories.every((story, i) => story.number === i + 1) ? null : `User stories must be numbered 1 to ${stories.length} in order; found ${stories.map((story) => story.number).join(", ")}.`;
	});
	has("testing decisions", (body) => {
		if (isEmpty(body)) return "`Testing Decisions` is empty.";
		return /seam/i.test(body) ? null : "`Testing Decisions` must name the seams that are tested (the word “seam” is not there).";
	});
	const { uses, problems: wrong } = members.length === 0 ? { uses: { repos: [], order: [] }, problems: [] } : usesOf(sections.get("repos"), members);
	problems.push(...wrong);
	return problems.length > 0 ? { problems } : { ok: { stories, ...uses } };
}
