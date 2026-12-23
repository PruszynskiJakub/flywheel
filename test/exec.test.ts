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
