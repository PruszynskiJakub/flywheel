/** Runs a command to its end. The only place that starts short-lived processes. */

export interface ExecRequest {
	readonly argv: readonly [string, ...string[]];
	readonly cwd?: string;
	/** The whole environment. Default: this process's. */
	readonly env?: Readonly<Record<string, string | undefined>>;
	readonly stdin?: string;
	/** Default one minute. */
	readonly timeoutMs?: number;
}

export interface ExecResult {
	/** 127 when the command could not be started. */
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly timedOut: boolean;
}

export type Exec = (request: ExecRequest) => Promise<ExecResult>;

export const exec: Exec = async ({ argv, cwd, env = process.env, stdin, timeoutMs = 60_000 }) => {
	const start = () =>
		Bun.spawn([...argv], {
			...(cwd === undefined ? {} : { cwd }),
			env: { ...env },
			stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
			stdout: "pipe",
			stderr: "pipe",
			// Its own process group, so a timeout ends its children too: an ssh left behind by git would
			// keep the pipes open, and we would wait on them for ever.
			detached: true,
		});
	let child: ReturnType<typeof start>;
	try {
		child = start();
	} catch (error) {
		return { code: 127, stdout: "", stderr: error instanceof Error ? error.message : String(error), timedOut: false };
	}
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch {
			// It ended just now.
		}
	}, timeoutMs);
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	clearTimeout(timer);
	return { code, stdout, stderr, timedOut };
};
