import { describe, expect, test } from "bun:test";
import { gitWith, isUnreachable } from "../../src/git/git.ts";
import { Unreachable } from "../../src/kernel/tick.ts";

describe("unreachable", () => {
	// The first six are from the MVP's watch.log.
	const away = [
		"ssh: connect to host github.com port 22: Undefined error: 0",
		"ssh: Could not resolve hostname github.com: nodename nor servname provided, or not known",
		"Connection to github.com closed by remote host.",
		"Connection closed by 140.82.121.4 port 22",
		"channel 0: open failed: administratively prohibited:",
		"ssh: connect to host gitlab.example.com port 22: Operation timed out",
		"git@github.com: Permission denied (publickey).",
		"fatal: could not read Username for 'https://github.com': terminal prompts disabled",
		"fatal: unable to access 'https://x/': The requested URL returned error: 503",
	];
	for (const stderr of away) test(stderr, () => expect(isUnreachable({ stderr, timedOut: false })).toBe(true));
	for (const stderr of ["! [rejected] main -> main (non-fast-forward)", "ERROR: Repository not found.", "remote: error: GH006: Protected branch update failed", "The requested URL returned error: 404"]) {
		test(`not: ${stderr}`, () => expect(isUnreachable({ stderr, timedOut: false })).toBe(false));
	}

	test("a git that hangs", async () => {
		const hanging = gitWith(async () => ({ code: 137, stdout: "", stderr: "", timedOut: true }));
		await expect(hanging.remote("/", "fetch")).rejects.toBeInstanceOf(Unreachable);
	});
});

test("a large repo has time to be cloned, and to be copied for a story", async () => {
	const minutes: Record<string, number> = {};
	const git = gitWith(async ({ argv, timeoutMs }) => {
		minutes[argv.at(-1) as string] = (timeoutMs ?? 60_000) / 60_000;
		return { code: 0, stdout: "", stderr: "", timedOut: false };
	});
	await git.remote("/", "clone", "first clone");
	await git.remote("/", "fetch", "fetch from origin");
	await git("/", "fetch", "copy for a story");
	await git.ask("/", "merge-base", "question");
	expect(minutes).toEqual({ "first clone": 30, "fetch from origin": 5, "copy for a story": 10, question: 10 });
});
