/** An agent's process: started once, found again after a restart, and ended with its children. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exec } from "../exec.ts";
import { shellJoin, shellQuote } from "./claude.ts";
import { ENV_RUN_DIR, RUN } from "./context.ts";

/**
 * The script that becomes the agent. Making the `started` folder is what decides who runs: a second
 * start of the same run finds it there and leaves. The process is recorded with its start time, because
 * a pid alone may belong to someone else after a restart of the machine.
 */
export const launchScript = (argv: readonly string[], cwd: string): string => `#!/bin/sh
here=$(dirname "$0")
mkdir "$here/${RUN.started}" 2>/dev/null || exit 0
echo "$$ $(LC_ALL=C ps -o lstart= -p $$)" > "$here/${RUN.started}/partial"
mv "$here/${RUN.started}/partial" "$here/${RUN.started}/process"
cd ${shellQuote(cwd)} || exit 1
exec ${shellJoin(argv)} < "$here/${RUN.prompt}" >> "$here/${RUN.log}" 2>&1
`;

const processFile = (runDir: string): string => join(runDir, RUN.started, "process");
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export const wasStarted = (runDir: string): boolean => existsSync(processFile(runDir));

/** Runs the launch script in the run's folder, apart from this process, and waits until it says it is there. */
export async function launch(runDir: string, env: Readonly<Record<string, string>>): Promise<void> {
	Bun.spawn(["sh", join(runDir, RUN.launch)], { env, stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true }).unref();
	for (let i = 0; i < 100; i++) {
		if (wasStarted(runDir)) return;
		await sleep(100);
	}
	throw new Error("the agent's process did not start in 10 seconds");
}

type Whose = "ours" | "gone" | "another's";

async function look(runDir: string): Promise<{ readonly pid: number; readonly whose: Whose }> {
	const [, pid = "", born = ""] = /^(\d+) +(.*)$/.exec(readFileSync(processFile(runDir), "utf8").trim()) ?? [];
	const { stdout } = await exec({ argv: ["ps", "-o", "lstart=", "-p", pid], env: { ...process.env, LC_ALL: "C" } });
	const now = stdout.trim();
	return { pid: Number(pid), whose: now === "" ? "gone" : now === born.trim() ? "ours" : "another's" };
}

export const isAlive = async (runDir: string): Promise<boolean> => wasStarted(runDir) && (await look(runDir)).whose === "ours";

/**
 * What still runs of this run outside the agent's group, as a server that was detached. All that an agent starts has
 * the run's folder in its environment, and nothing else has: a shell of the dev's in the same folder is not touched.
 * macOS hides the environment of its own tools, such as `sleep`, so those are not found.
 */
async function strays(runDir: string): Promise<number[]> {
	const { stdout } = await exec({ argv: ["ps", process.platform === "darwin" ? "-axEww" : "axeww", "-o", "pid=,command="] });
	const mark = ` ${ENV_RUN_DIR}=${runDir}`;
	return stdout.split("\n").flatMap((line) => {
		const pid = Number.parseInt(line, 10);
		return pid > 1 && pid !== process.pid && `${line} `.includes(`${mark} `) ? [pid] : [];
	});
}

async function endStrays(runDir: string): Promise<void> {
	for (let i = 0; i < 30; i++) {
		// Looked up again each time, so that no number is used after it was given away.
		const left = await strays(runDir);
		if (left.length === 0) return;
		for (const pid of left) {
			try {
				if (i === 0 || i === 29) process.kill(pid, i === 0 ? "SIGTERM" : "SIGKILL");
			} catch {
				// Gone already.
			}
		}
		await sleep(100);
	}
}

/** Ends the agent and whatever it left running, such as a dev server. */
export async function end(runDir: string): Promise<void> {
	if (!wasStarted(runDir)) return;
	await endGroup(runDir);
	await endStrays(runDir);
}

async function endGroup(runDir: string): Promise<void> {
	const { pid, whose } = await look(runDir);
	// While anything of the group lives, its number is not given away. If the number is someone else's, the group is gone.
	if (whose === "another's" || !Number.isInteger(pid) || pid <= 1) return;
	const signal = (name: "SIGTERM" | "SIGKILL"): boolean => {
		try {
			process.kill(-pid, name);
			return true;
		} catch {
			return false;
		}
	};
	if (!signal("SIGTERM")) return;
	for (let i = 0; i < 30; i++) {
		await sleep(100);
		try {
			process.kill(-pid, 0);
		} catch {
			return;
		}
	}
	signal("SIGKILL");
}
