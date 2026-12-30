import type { Exec, ExecResult } from "../exec.ts";
import { Unreachable } from "../kernel/tick.ts";

/** git in one folder. */
export interface Git {
	/** Trimmed output. Throws when git fails. */
	(cwd: string, ...args: string[]): Promise<string>;
	/** Whether git exits 0; for questions such as `merge-base --is-ancestor`. Throws on anything but 0 or 1. */
	ask(cwd: string, ...args: string[]): Promise<boolean>;
	/** As the plain call, for commands that talk to origin: throws Unreachable when origin could not be asked. */
	remote(cwd: string, ...args: string[]): Promise<string>;
	/** The same git, whose commands end when the signal says so. */
	until(signal: AbortSignal): Git;
	/** The same git with an index of its own in this file: for a commit that leaves the checkout alone. */
	withIndex(file: string): Git;
}

/** A hook or a parent git sets these, and they would point git at another repository than `-C` says. */
const LOCATION = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX"];

/**
 * How git, ssh and curl say the other side could not be asked, or did not know who was asking.
 * Anything else that fails is a refusal, so that a person hears of it.
 */
const UNREACHABLE = [
	/could not resolve host/i,
	/connect to host|failed to connect|couldn't connect/i,
	/connection (to \S+ )?(was )?(closed|reset|refused|timed out)/i,
	/operation timed out|network is (down|unreachable)|no route to host/i,
	/open failed: administratively prohibited/i,
	/permission denied \(|authentication failed|could not read (username|password)/i,
	/returned error: (5\d\d|429)/i,
];

export const isUnreachable = (result: Pick<ExecResult, "stderr" | "timedOut">): boolean => result.timedOut || UNREACHABLE.some((pattern) => pattern.test(result.stderr));

/** What an agent may have put in a repo must not run with the dev's rights, and no hook is for us. */
const HARMLESS = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

/**
 * Nothing may take for ever: a push holds up every story, and a run that is prepared takes the place of an agent.
 * But what is cut off starts from nothing the next time.
 */
const LOCAL_TIMEOUT = 10 * 60_000;
const REMOTE_TIMEOUT = 5 * 60_000;
/** The whole of a repo, once for each on this machine. */
const CLONE_TIMEOUT = 30 * 60_000;

export function gitWith(exec: Exec, bin = "git", index?: string): Git {
	const env: Record<string, string | undefined> = { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" };
	for (const name of LOCATION) delete env[name];
	if (index !== undefined) env.GIT_INDEX_FILE = index;

	const run = (cwd: string, args: readonly string[], timeoutMs = LOCAL_TIMEOUT): Promise<ExecResult> =>
		exec({ argv: [bin, "-C", cwd, ...HARMLESS, ...args], env, timeoutMs });
	const failure = (args: readonly string[], result: ExecResult): string =>
		`git ${args.join(" ")}: ${result.timedOut ? "timed out" : result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`;

	const git = async (cwd: string, ...args: string[]): Promise<string> => {
		const result = await run(cwd, args);
		if (result.code !== 0) throw new Error(failure(args, result));
		return result.stdout.trimEnd();
	};
	return Object.assign(git, {
		async ask(cwd: string, ...args: string[]) {
			const result = await run(cwd, args);
			if (result.code > 1 || result.timedOut) throw new Error(failure(args, result));
			return result.code === 0;
		},
		async remote(cwd: string, ...args: string[]) {
			const result = await run(cwd, args, args[0] === "clone" ? CLONE_TIMEOUT : REMOTE_TIMEOUT);
			if (result.code === 0) return result.stdout.trimEnd();
			throw isUnreachable(result) ? new Unreachable(failure(args, result)) : new Error(failure(args, result));
		},
		until: (signal: AbortSignal): Git => gitWith((request) => exec({ ...request, signal }), bin, index),
		withIndex: (file: string): Git => gitWith(exec, bin, file),
	});
}
