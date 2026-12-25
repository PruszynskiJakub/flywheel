import type { Exec, ExecResult } from "../exec.ts";
import { Unreachable } from "../kernel/tick.ts";

/** GitHub's REST API, one JSON request at a time. */
export interface Api {
	<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T>;
	/** Every page of a list. */
	all<T>(path: string): Promise<T[]>;
}

/** How gh says GitHub could not be asked, or did not accept who was asking. Anything else is a refusal. */
const UNREACHABLE = [
	/HTTP (401|429|5\d\d)/,
	/rate limit/i,
	/SAML enforcement/i,
	/gh auth (login|refresh)/i,
	/error connecting to|no such host|dial tcp|could not resolve/i,
	/timeout|timed out|connection (reset|refused)|network is (down|unreachable)|unexpected EOF/i,
];

const TIMEOUT = 60_000;

/** Goes through `gh`, which knows how the dev is signed in. */
export function githubApi(exec: Exec, bin = "gh"): Api {
	async function call(path: string, args: readonly string[], stdin?: string): Promise<string> {
		const result = await exec({ argv: [bin, "api", ...args], timeoutMs: TIMEOUT, ...(stdin === undefined ? {} : { stdin }) });
		if (result.code === 0) return result.stdout;
		const why = `GitHub, ${path}: ${reason(result)}`;
		throw result.timedOut || UNREACHABLE.some((pattern) => pattern.test(result.stderr)) ? new Unreachable(why) : new Error(why);
	}
	const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
		const args = ["--method", method, path, ...(body === undefined ? [] : ["--input", "-"])];
		return JSON.parse(await call(path, args, body === undefined ? undefined : JSON.stringify(body))) as T;
	};
	return Object.assign(api, {
		async all<T>(path: string): Promise<T[]> {
			const url = `${path}${path.includes("?") ? "&" : "?"}per_page=100`;
			return (JSON.parse(await call(path, ["--paginate", "--slurp", url])) as T[][]).flat();
		},
	});
}

/** GitHub's own words: gh prints a short line, and the answer with the details goes to stdout. */
function reason(result: ExecResult): string {
	if (result.timedOut) return "timed out";
	let details = "";
	try {
		const { errors } = JSON.parse(result.stdout) as { errors?: readonly { message?: string }[] };
		details = (errors ?? []).flatMap((error) => (error.message ? [error.message] : [])).join("; ");
	} catch {
		// Not JSON: the short line has to do.
	}
	const line = result.stderr.trim().split("\n")[0] || `exit ${result.code}`;
	return details && !line.includes(details) ? `${line} (${details})` : line;
}
