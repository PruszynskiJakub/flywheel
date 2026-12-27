import { expect, test } from "bun:test";
import { fold } from "../src/kernel/story.ts";
import { world } from "../src/world.ts";
import { LIMITS, ONE_REPO } from "./sim.ts";

test("what works on this machine is done one at a time, also when stories are looked at side by side", async () => {
	let under = 0;
	let most = 0;
	const alone = async <T>(result: T): Promise<T> => {
		most = Math.max(most, ++under);
		await Bun.sleep(2);
		under--;
		return result;
	};
	const real = world({
		assignment: () => ({ issue: null, repos: [] }),
		runs: { halt: () => alone([]), observe: () => alone([]), workspace: () => ({}) },
		w: { push: () => alone(undefined) },
	} as never);
	const story = (id: string, stopped = false) =>
		fold([{ type: "opened", story: id, home: "home", repos: ONE_REPO, limits: LIMITS, at: 1 }, ...(stopped ? [{ type: "stopped", reason: "enough", at: 2 } as const] : [])]);
	await Promise.all([real.observe(story("a")), real.observe(story("b", true)), real.observe(story("c")), real.perform(story("d"), { key: "push:home:1", do: "push", repo: "home", sha: "1" })]);
	expect(most).toBe(1);
});
