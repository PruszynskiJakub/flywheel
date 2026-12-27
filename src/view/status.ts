/** What a person sees of the stories. Reads the journal, writes nothing. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Issue } from "../forge/github.ts";
import { isOver, latest } from "../intake/intake.ts";
import { decide, type Decision } from "../kernel/decide.ts";
import type { Millis, RepoName, RunEnd } from "../kernel/fact.ts";
import { lastRun, launchedAt, type Run, type Story } from "../kernel/story.ts";
import { type Journal, type Load, outage } from "../kernel/tick.ts";
import { RUN } from "../run/context.ts";

const MINUTE = 60_000;
export function ago(ms: Millis): string {
	const minutes = Math.max(0, Math.round(ms / MINUTE));
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return hours < 48 ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ""}` : `${Math.floor(hours / 24)}d`;
}
const firstLine = (text: string, max = 160): string => {
	const line = text.trim().split("\n")[0] ?? "";
	return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

const whyText = ({ cause }: Run): string => `${cause.why}${"slices" in cause && cause.slices ? " of the slices" : ""}`;

function doing(story: Story, next: Decision, now: Millis): string {
	const run = lastRun(story);
	const pr = story.prs.get(story.home)?.url;
	/** The PRs of these repos: on the same line when there is one, else one below the other in merge order. */
	const prs = (names: readonly RepoName[]): string => (names.length === 1 ? `  ${story.prs.get(names[0] as RepoName)?.url ?? ""}` : names.map((name) => `\n        ${name}  ${story.prs.get(name)?.url ?? ""}`).join(""));
	if ("over" in next) return `${next.over}${pr ? `  ${pr}` : ""}`;
	if ("stop" in next) return `stopping: ${firstLine(next.stop)}`;
	if ("do" in next) return next.do.do !== "run" ? `about to ${next.do.do}` : story.pending ? `preparing a ${next.do.role} for ${ago(now - (run?.startedAt ?? now))}` : `waiting to start a ${next.do.role}`;
	const { wait } = next;
	switch (wait.for) {
		case "run":
			return `${run?.role ?? "agent"} at work for ${ago(now - (run ? (launchedAt(story, run) ?? run.startedAt) : now))} (${wait.run}, ${run ? whyText(run) : ""})`;
		case "answer":
			return `WAITS FOR YOUR ANSWER on the issue: ${run?.end?.how === "asked" ? firstLine(run.end.question) : ""}`;
		case "dev":
			return `STOPPED: ${firstLine(wait.reason)}`;
		case "merge":
			return `READY FOR YOU TO MERGE${wait.repos.length > 1 && story.work?.spec.order ? ", in this order" : ""}${prs(wait.repos)}`;
		case "ci":
			return `waiting for CI${prs(wait.repos)}`;
		case "forge":
			return `waiting for GitHub: ${firstLine(wait.cause)}`;
		case "agents":
			return `agents die before they do anything, trying again in ${ago(wait.until - now)}: ${firstLine(wait.error)}`;
		case "retry":
			return `trying ${wait.key.split(":")[0]} again in ${ago(wait.until - now)}: ${firstLine(wait.error)}`;
	}
}

/** Why no agent is started anywhere on this machine. Empty when nothing is wrong. */
export function outageText(stories: readonly Story[], now: Millis): string {
	const trouble = outage(stories, now);
	if (!trouble) return "";
	const next = trouble.probing ? "one is trying now" : now < trouble.until ? `one tries again in ${ago(trouble.until - now)}` : "one tries on the next pass";
	return `AGENTS CANNOT WORK, so none is started; ${next}: ${firstLine(trouble.why)}`;
}

/** It would start an agent now if it could. */
export const wantsAgent = (story: Story, now: Millis): boolean => {
	const next = decide(story, now);
	return "do" in next && next.do.do === "run" && !story.pending;
};

/** Why an agent waits though there is a place for it. */
export const heldText = ({ why, load }: { readonly why: string; readonly load: Load | null }): string =>
	`NO AGENT STARTS FOR NOW: ${why}${load ? ` (processor ${Math.round(load.busy)}% in use${load.freeMemory === null ? "" : `, ${load.freeMemory}% of the memory free`})` : ""}. After ten quiet minutes one starts all the same.`;

/** The open stories, and the ones that ended in the last week. */
export function statusText(stories: readonly Story[], now: Millis): string {
	const lines = stories.flatMap((story) => {
		const next = decide(story, now);
		const last = Math.max(story.openedAt, story.done.get("release:story") ?? 0);
		if ("over" in next && now - last > 7 * 24 * 60 * MINUTE) return [];
		return [`${story.id}  ${story.work?.title ?? ""}\n    ${doing(story, next, now)}`];
	});
	return lines.length > 0 ? lines.join("\n") : "No stories. Label an issue, or run `flywheel run <issue>`.";
}

/** Issues with the label that no story is about yet. The watch may simply not have looked since. */
export function untakenText(repo: string, issues: readonly Issue[], journal: Journal, now: Millis): string {
	const untaken = issues.filter(({ number }) => {
		try {
			const { story } = latest(journal, repo, number);
			return !story || isOver(story, now);
		} catch {
			// Its journal cannot be read, which is told by itself.
			return false;
		}
	});
	return untaken.map(({ number, title }) => `${repo}#${number}  ${title}\n    labelled, not taken yet`).join("\n");
}

function ending(end: RunEnd | null): string {
	if (!end) return "running";
	switch (end.how) {
		case "finished":
			return `finished ${end.outcome}: ${firstLine(end.summary)}`;
		case "reviewed":
			return `reviewed: ${end.open.filter((f) => f.blocking).length} blocking, ${end.open.filter((f) => !f.blocking).length} other findings open`;
		case "asked":
			return `asked: ${firstLine(end.question)}`;
		case "lost":
			return `lost: ${firstLine(end.why)}`;
	}
}

/** What an agent said and did, from its stream of events. */
export function digest(log: string, last = 30): string[] {
	const out: string[] = [];
	for (const line of log.split("\n")) {
		let event: { type?: string; result?: unknown; message?: { content?: unknown } };
		try {
			event = JSON.parse(line);
		} catch {
			if (line.trim()) out.push(firstLine(line));
			continue;
		}
		const content = event.type === "assistant" && Array.isArray(event.message?.content) ? (event.message.content as { type: string; text?: string; name?: string; input?: Record<string, unknown> }[]) : [];
		for (const part of content) {
			if (part.type === "text" && part.text?.trim()) out.push(firstLine(part.text));
			if (part.type === "tool_use") out.push(`> ${part.name} ${firstLine(String(part.input?.command ?? part.input?.file_path ?? part.input?.pattern ?? part.input?.description ?? ""))}`);
		}
	}
	return out.slice(-last);
}

export function logsText(story: Story, now: Millis, dirOf: (run: Run) => string): string {
	const out = [statusText([story], now), ""];
	for (const run of story.runs) out.push(`${run.id}  ${whyText(run)}${run.retry ? ", retry" : ""}  ${ago((run.end?.at ?? now) - run.startedAt)}  ${ending(run.end)}`);
	const run = lastRun(story);
	const file = run && join(dirOf(run), RUN.log);
	if (file && existsSync(file)) out.push("", `The last of ${run.id} (all of it: ${file})`, ...digest(readFileSync(file, "utf8")).map((line) => `  ${line}`));
	return out.join("\n");
}
