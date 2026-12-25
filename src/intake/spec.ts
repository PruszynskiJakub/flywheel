import type { UserStory } from "../run/context.ts";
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

/** Whether work may start on this spec: its user stories, or everything that is wrong with it. */
export function checkSpec(text: string): Checked<readonly UserStory[]> {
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
	return problems.length > 0 ? { problems } : { ok: stories };
}
