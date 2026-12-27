import { expect, test } from "bun:test";
import { exec } from "../src/exec.ts";

test("gives back output, code and stdin", async () => {
	expect(await exec({ argv: ["sh", "-c", "cat; echo oops >&2; exit 3"], stdin: "hi" })).toEqual({ code: 3, stdout: "hi", stderr: "oops\n", timedOut: false });
});

test("a command that does not exist is code 127", async () => {
	expect((await exec({ argv: ["no-such-command-here"] })).code).toBe(127);
});

test("a timeout ends the children too, so it does not wait on their output", async () => {
	const before = Date.now();
	const result = await exec({ argv: ["sh", "-c", "sleep 20 & sleep 20"], timeoutMs: 200 });
	expect(result.timedOut).toBe(true);
	expect(Date.now() - before).toBeLessThan(3_000);
});

test("a signal ends it and its children, and lets it clean up first", async () => {
	const stop = new AbortController();
	const before = Date.now();
	const going = exec({ argv: ["sh", "-c", "trap 'echo clean; exit 1' TERM; sleep 20 & wait"], signal: stop.signal });
	setTimeout(() => stop.abort(), 200);
	expect(await going).toEqual({ code: 1, stdout: "clean\n", stderr: "", timedOut: false });
	expect(Date.now() - before).toBeLessThan(3_000);
	expect((await exec({ argv: ["echo", "hi"], signal: stop.signal })).stdout).toBe("");
});
