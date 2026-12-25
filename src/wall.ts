/**
 * The client wall. A member repo may belong to someone who must not learn of the home: where it is, which
 * issue the work comes from, or that Flywheel keeps files there. Pure; the places that write to a member
 * (git's push and the forge) ask it first.
 */
export interface Wall {
	/** The home, as `owner/name`. */
	readonly slug: string;
	/** The issue in the home. */
	readonly issue: number;
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (text: string): RegExp => new RegExp(`(^|[^\\w-])${escaped(text)}($|[^\\w-])`, "i");

/** A home called `acme/app` cannot be found by `app` alone: that is a word any text may use. */
export const isTelling = (slug: string): boolean => /[-_.\d]/.test(slug.split("/")[1] ?? "");

function names(text: string, { slug }: Wall): string[] {
	if (word(slug).test(text)) return [`names the home, ${slug}`];
	const name = slug.split("/")[1] ?? slug;
	return isTelling(slug) && word(name).test(text) ? [`names the home, ${name}`] : [];
}

/** What a text for people gives away: a commit message, or a PR's title and body. */
export function textCrossings(text: string, wall: Wall): string[] {
	const n = wall.issue;
	return [
		...names(text, wall),
		// Not `acme/api#7`, `&#7;` or `/#7`: those are about something else.
		...(new RegExp(`(^|[^\\w&/#])#${n}(?!\\w)|\\b(issue|gh)[ -]#?${n}(?!\\w)`, "i").test(text) ? [`names the home's issue, #${n}`] : []),
		...(/(^|[^\w])\.agents\//.test(text) ? ["names a path in `.agents/`"] : []),
		...(/\bevidence\/[0-9a-f]{12}\b/.test(text) ? ["links a proof file, which is in the home"] : []),
	];
}

/**
 * What a line of code gives away. A number alone is not looked at: `#7` is a colour or a list item as often as
 * an issue. A repo may have `.agents/` of its own, but no specs of ours.
 */
export const codeCrossings = (line: string, wall: Wall): string[] => [...names(line, wall), ...(line.includes(".agents/specs/") ? ["names a path in `.agents/specs/`"] : [])];

/** Flywheel's folder never goes to a member. */
export const isOurs = (path: string): boolean => path === ".agents" || path.startsWith(".agents/");
