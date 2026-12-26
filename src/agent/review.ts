import { join } from "node:path";
import type { Finding as OpenFinding, Revision, RunId } from "../kernel/fact.ts";
import type { Wish } from "../kernel/story.ts";
import { RUN, readJson, type RunContext, showHeads } from "../run/context.ts";

export type Axis = "spec" | "standards";
export type Status = "open" | "fixed" | "withdrawn";

export interface NewFinding {
	readonly axis: Axis;
	readonly blocking: boolean;
	/** Starts with the repo's folder: `home/src/auth.ts`. */
	readonly file: string;
	readonly line: number | null;
	readonly evidence: string;
	readonly consequence: string;
	readonly fix: string;
	readonly label: string | null;
}

export interface StatusUpdate {
	readonly id: string;
	readonly status: Status;
	readonly why: string | null;
}

/** What the reviewer submits. It holds no verdict: that follows from what is open. */
export interface Submission {
	readonly statuses: readonly StatusUpdate[];
	readonly findings: readonly NewFinding[];
	readonly unverified: readonly string[];
}

/** One round as recorded: the submission, with ids for the new findings. */
export interface Round {
	readonly run: RunId;
	/** It judged the slices, before anything was built. */
	readonly ofSlices?: true;
	readonly revision: Revision;
	readonly statuses: readonly StatusUpdate[];
	readonly findings: readonly (NewFinding & { readonly id: string })[];
	readonly unverified: readonly string[];
}

export type Finding = Round["findings"][number] & { readonly status: Status };

/** What the dev asked for, as a finding: a reviewer has to say that it is met. */
const asFinding = ({ id, text }: Wish): Finding => ({ id, status: "open", axis: "spec", blocking: true, file: "the dev's request", line: null, evidence: text, consequence: "", fix: "", label: null });

/** Whether the reviewer of this round was told of the wish. */
const knew = (round: Round, wish: Wish): boolean => wish.after < Number.parseInt(round.run, 10);

/** Every finding of the story, the dev's wishes among them, and where it stands after these rounds. */
export function findingsAfter(rounds: readonly Round[], wishes: readonly Wish[] = []): Finding[] {
	const all = new Map<string, Finding>(wishes.map((wish) => [wish.id, asFinding(wish)]));
	for (const round of rounds) {
		for (const { id, status } of round.statuses) {
			const finding = all.get(id);
			if (finding) all.set(id, { ...finding, status });
		}
		for (const finding of round.findings) all.set(finding.id, { ...finding, status: "open" });
	}
	return [...all.values()];
}

export const openAfter = (rounds: readonly Round[], wishes: readonly Wish[] = []): Finding[] => findingsAfter(rounds, wishes).filter((finding) => finding.status === "open");

/** The rounds of the story's earlier runs. */
export const earlierRounds = (ctx: Pick<RunContext, "earlier">): Round[] =>
	ctx.earlier.flatMap((dir) => {
		const round = readJson<Round>(join(dir, RUN.review));
		return round ? [round] : [];
	});

export function toRound(submission: Submission, earlier: readonly Round[], run: RunId, revision: Revision): Round {
	const next = findingsAfter(earlier).length + 1;
	return { run, revision, statuses: submission.statuses, unverified: submission.unverified, findings: submission.findings.map((finding, i) => ({ id: `R${next + i}`, ...finding })) };
}

export const toKernel = (findings: readonly Finding[]): OpenFinding[] => findings.map(({ id, blocking }) => ({ id, blocking }));

/** One line, so that a reviewer's text can never start a heading of its own. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();

const place = ({ file, line }: NewFinding): string => `\`${line === null ? file : `${file}:${line}`}\``;

function renderRound(rounds: readonly Round[], index: number, wishes: readonly Wish[]): string {
	const round = rounds[index] as Round;
	// Only what this reviewer knew of, so that a later wish changes nothing in an earlier round.
	const known = wishes.filter((wish) => knew(round, wish));
	const fresh = known.filter((wish) => !rounds.slice(0, index).some((earlier) => knew(earlier, wish)));
	const before = openAfter(rounds.slice(0, index), known);
	const blocked = openAfter(rounds.slice(0, index + 1), known).some((finding) => finding.blocking);
	const out = [`## Round ${index + 1}${round.ofSlices ? " (the slices)" : ""} — ${showHeads(round.revision)} — ${blocked ? "Request changes" : "Approve"}`, ""];
	if (fresh.length > 0) out.push("### What the dev asked for", "", ...fresh.map(({ id, text }) => `- **${id}**: ${flat(text)}`), "");
	if (index > 0 || known.length > 0) {
		out.push("### Earlier findings", "");
		const said = new Map(round.statuses.map((s) => [s.id, s]));
		for (const { id } of before) {
			const now = said.get(id);
			out.push(`- ${id} ${now?.status === "open" || !now ? "still open" : now.status}${now?.why ? `: ${flat(now.why)}` : ""}`);
		}
		if (before.length === 0) out.push("Nothing was open.");
		out.push("");
	}
	for (const [axis, title] of [["spec", "Spec"], ["standards", "Standards"]] as const) {
		out.push(`### ${title}`, "");
		const found = round.findings.filter((finding) => finding.axis === axis);
		for (const f of found) {
			const text = [f.evidence, f.consequence, f.fix].map(flat).filter(Boolean).join(" → ");
			out.push(`- **${f.id} · ${f.blocking ? "blocking" : "non-blocking"}** — ${f.label ? `${flat(f.label)} in ` : ""}${place(f)}: ${text}`);
		}
		if (found.length === 0) out.push("No findings.");
		out.push("");
	}
	out.push("### Unverified", "", ...(round.unverified.length > 0 ? round.unverified.map((u) => `- ${flat(u)}`) : ["Nothing."]), "");
	return out.join("\n");
}

/** The whole of review.md. Earlier rounds never change, so the file only ever grows. */
export const renderReview = (rounds: readonly Round[], wishes: readonly Wish[] = []): string => ["# Review", "", ...rounds.map((_, i) => renderRound(rounds, i, wishes))].join("\n");

export const SHAPE = `{
  "statuses": [ { "id": "R1", "status": "fixed" }, { "id": "R2", "status": "open", "why": "still ..." }, { "id": "R3", "status": "withdrawn", "why": "..." } ],
  "findings": [ { "axis": "spec | standards", "severity": "blocking | non-blocking", "file": "home/src/x.ts", "line": 12,
                  "evidence": "what you saw", "consequence": "what goes wrong", "fix": "what done looks like", "label": "optional, e.g. possible Feature Envy" } ],
  "unverified": [ "what you did not check and why" ]
}`;

type Fields = Readonly<Record<string, unknown>>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {});
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Reads the reviewer's JSON, or says everything that is wrong with it. */
export function parseSubmission(json: string, openIds: readonly string[], repos: readonly string[]): { readonly ok: Submission } | { readonly problems: readonly string[] } {
	let raw: Fields;
	try {
		raw = fields(JSON.parse(json));
	} catch (error) {
		return { problems: [`stdin is not valid JSON (${error instanceof Error ? error.message : String(error)})`] };
	}
	const problems: string[] = [];
	const list = (key: string): readonly unknown[] => {
		const value = raw[key];
		if (Array.isArray(value)) return value;
		problems.push(`"${key}" must be an array (empty when there is nothing)`);
		return [];
	};
	const statuses = list("statuses").map((entry, i): StatusUpdate => {
		const o = fields(entry);
		const why = text(o.why) || null;
		if (!openIds.includes(text(o.id))) problems.push(`statuses[${i}]: "${text(o.id)}" is not an open finding (open: ${openIds.join(", ") || "none"})`);
		if (o.status !== "open" && o.status !== "fixed" && o.status !== "withdrawn") problems.push(`statuses[${i}]: "status" must be open, fixed or withdrawn`);
		else if (o.status !== "fixed" && why === null) problems.push(`statuses[${i}]: ${o.status} needs a "why"`);
		return { id: text(o.id), status: o.status as Status, why };
	});
	const missing = openIds.filter((id) => !statuses.some((s) => s.id === id));
	if (missing.length > 0) problems.push(`give every open finding a status; missing: ${missing.join(", ")}`);
	const findings = list("findings").map((entry, i): NewFinding => {
		const o = fields(entry);
		const need = (ok: boolean, what: string): void => void (ok || problems.push(`findings[${i}] needs ${what}`));
		const file = text(o.file).replace(/^\.\//, "");
		need(o.axis === "spec" || o.axis === "standards", '"axis" (spec or standards)');
		need(o.severity === "blocking" || o.severity === "non-blocking", '"severity" (blocking or non-blocking)');
		need(repos.some((repo) => file.startsWith(`${repo}/`)), `"file" starting with its repo's folder (${repos.map((r) => `${r}/`).join(", ")})`);
		need(o.line === undefined || o.line === null || (Number.isInteger(o.line) && (o.line as number) > 0), '"line" as a positive whole number or null');
		need(text(o.evidence) !== "", '"evidence" (what you saw)');
		need(o.axis !== "spec" || text(o.consequence) !== "", '"consequence" (what goes wrong because of it)');
		need(text(o.fix) !== "", '"fix" (what done looks like)');
		return {
			axis: o.axis as Axis,
			blocking: o.severity === "blocking",
			file,
			line: typeof o.line === "number" ? o.line : null,
			evidence: text(o.evidence),
			consequence: text(o.consequence),
			fix: text(o.fix),
			label: text(o.label) || null,
		};
	});
	const unverified = list("unverified").map(text).filter(Boolean);
	return problems.length > 0 ? { problems } : { ok: { statuses, findings, unverified } };
}
