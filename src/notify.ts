/** Tells the dev that something waits for them, with a command of their own choosing. */
import type { Exec } from "./exec.ts";
import { decide } from "./kernel/decide.ts";
import type { Millis } from "./kernel/fact.ts";
import { lastRun, type Story } from "./kernel/story.ts";

export interface News {
	/** The same for as long as the same thing waits. */
	readonly about: string;
	readonly what: "question" | "stopped" | "ready" | "agents" | "unreachable";
	readonly text: string;
	readonly url: string;
}

/** What the story waits for the dev to do, if it does. */
export function waitsForDev(story: Story, now: Millis): News | null {
	const next = decide(story, now);
	if (!("wait" in next)) return null;
	const { wait } = next;
	const url = story.work?.issue.url ?? "";
	switch (wait.for) {
		case "answer": {
			const end = lastRun(story)?.end;
			return { about: `answer:${wait.run}`, what: "question", text: end?.how === "asked" ? end.question : "", url };
		}
		case "dev":
			// They know what they stopped themselves.
			return story.stop?.by === "dev" ? null : { about: `stop:${story.stops}`, what: "stopped", text: wait.reason, url };
		case "merge": {
			const [first] = wait.repos;
			return { about: `merge:${story.runs.length}:${wait.repos.join(",")}`, what: "ready", text: `ready for you to merge${wait.repos.length > 1 ? `: ${wait.repos.join(", ")}` : ""}`, url: (first && story.prs.get(first)?.url) ?? url };
		}
		default:
			return null;
	}
}

/** A network that is away for a moment comes back by itself. After this long the dev may have to do something, such as sign in. */
export const LONG_AWAY = 30 * 60_000;

/** What the story waits for because it cannot be reached, and since when. */
export function outOfReach(story: Story, now: Millis): { readonly since: Millis; readonly why: string } | null {
	const next = decide(story, now);
	if (!("wait" in next)) return null;
	const { wait } = next;
	if (wait.for === "retry") return story.pending?.unreachableSince != null ? { since: story.pending.unreachableSince, why: wait.error } : null;
	const seen = wait.for === "forge" ? story.seen.get(wait.repo) : undefined;
	return seen?.state.is === "unreachable" ? { since: seen.at, why: seen.state.cause } : null;
}

/** Runs the command. The news is in its environment and never in the command itself, since agents write some of it. */
export async function notify(exec: Exec, command: string, title: string, { what, text, url }: News): Promise<void> {
	const flat = text.replace(/\s+/g, " ").trim().slice(0, 300);
	const env = { ...process.env, FLYWHEEL_TITLE: title, FLYWHEEL_WHAT: what, FLYWHEEL_TEXT: flat, FLYWHEEL_URL: url };
	const { code, stderr, timedOut } = await exec({ argv: ["sh", "-c", command], env, timeoutMs: 20_000 });
	if (code !== 0) throw new Error(timedOut ? "timed out" : stderr.trim().split("\n")[0] || `exit ${code}`);
}
