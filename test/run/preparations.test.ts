import { afterAll, expect, test } from "bun:test";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { exec } from "../../src/exec.ts";
import { gitWith } from "../../src/git/git.ts";
import { type Background, pathOf, type Workspace, workspaces } from "../../src/git/workspace.ts";
import { preparations } from "../../src/run/preparations.ts";
import { git, realRepos } from "../git/repos.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});
/** Something that ends when it is told to. */
const held = () => Promise.withResolvers<void>();
const never = ({ signal }: Background): Promise<void> => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("given up"))));

test("it is not yet there, then it is, and each trouble is told once", async () => {
	const all = preparations();
	const work = held();
	expect(await all.begin("s", "1", () => work.promise)).toBe("not yet");
	expect(await all.begin("s", "1", () => Promise.reject(new Error("begun twice")))).toBe("not yet");
	work.resolve();
	await all.settled();
	expect(await all.begin("s", "1", never)).toBeUndefined();

	await all.begin("s", "2", () => Promise.reject(new Error("no such host")));
	await all.settled();
	await expect(all.begin("s", "2", never)).rejects.toThrow("no such host");
	expect(await all.begin("s", "2", async () => {})).toBe("not yet");
});

test("another run of the story takes its place only when nothing of the first is at work", async () => {
	const all = preparations();
	const order: string[] = [];
	await all.begin("s", "1", async (background) => {
		await never(background).catch(() => {});
		await Bun.sleep(50);
		order.push("first is over");
	});
	await all.begin("s", "2", async () => void order.push("second"));
	await all.settled();
	expect(order).toEqual(["first is over", "second"]);
});

test("one at a time in a clone; who gives up waits for nobody, and lets nobody in early", async () => {
	const all = preparations();
	const [first, order] = [held(), [] as string[]];
	await all.begin("a", "1", ({ inTurn }) => inTurn("clone", async () => (await first.promise, void order.push("a"))));
	await all.begin("b", "1", ({ inTurn }) => inTurn("clone", async () => void order.push("b")));
	await all.begin("c", "1", ({ inTurn }) => inTurn("clone", async () => void order.push("c")));
	expect(await all.unlessBusy("clone", async () => void order.push("intake"))).toBe(false);
	await all.giveUp("b");
	await Bun.sleep(20);
	expect(order).toEqual([]);
	first.resolve();
	await all.settled();
	expect(order).toEqual(["a", "c"]);
	expect(await all.unlessBusy("clone", async () => void order.push("intake"))).toBe(true);
});

test("after the end nothing begins any more", async () => {
	const all = preparations();
	await all.begin("a", "1", never);
	await all.close();
	let begun = false;
	expect(await all.begin("b", "1", async () => void (begun = true))).toBe("not yet");
	expect(begun).toBe(false);
});

/** Two stories on one repo that has no clone yet. */
async function twoStories(): Promise<{ readonly clone: string; readonly stories: readonly [Workspace, Workspace] }> {
	const { root, at } = await realRepos(["home"]);
	roots.push(root);
	const clone = join(root, "clones", "api");
	const story = (name: string): Workspace => ({ dir: join(root, "stories", name), branch: `flywheel/${name}`, sites: [{ name: "api", clone, origin: at("origin", "home"), base: "main", writable: true, own: [], wall: null }] });
	return { clone, stories: [story("1-a"), story("2-b")] };
}

test("two stories that need the same new repo at once both get it", async () => {
	const { clone, stories } = await twoStories();
	let clones = 0;
	const w = workspaces(gitWith((request) => (request.argv.includes("clone") && clones++, exec(request))));
	const all = preparations();
	for (const ws of stories) await all.begin(ws.branch, "1", (background) => w.prepare(ws, false, background));
	await all.settled();
	for (const ws of stories) {
		expect(await all.begin(ws.branch, "1", never)).toBeUndefined();
		expect(await git(pathOf(ws, "api"), "branch", "--show-current")).toBe(ws.branch);
	}
	expect(clones).toBe(1);
	expect(readdirSync(dirname(clone))).toEqual(["api"]);
});

test("cut off at any git command, it can be done again", async () => {
	const { clone, stories: [ws] } = await twoStories();
	const clean = (): void => [dirname(clone), ws.dir].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
	/** Prepares it, and gives up when that git command begins. Returns how many began. */
	const cutAt = async (at: number): Promise<number> => {
		let count = 0;
		const all = preparations();
		const w = workspaces(
			gitWith((request) => {
				const going = exec(request);
				if (++count === at) void all.giveUp("s");
				return going;
			}),
		);
		await all.begin("s", "1", (background) => w.prepare(ws, false, background));
		await all.settled();
		await all.giveUp("s");
		return count;
	};
	const commands = await cutAt(0);
	expect(commands).toBeGreaterThan(10);
	for (let at = 1; at <= commands; at++) {
		clean();
		await cutAt(at);
		// A fetch may have been left to end by itself.
		await Bun.sleep(100);
		await workspaces(git).prepare(ws);
		expect(await git(pathOf(ws, "api"), "status", "--porcelain", "--branch"), `cut at ${at}`).toBe(`## ${ws.branch}`);
		expect(existsSync(`${clone}.new`), `cut at ${at}`).toBe(false);
	}
}, 60_000);

test("a ref that somebody else is changing is tried again", async () => {
	const { stories: [ws] } = await twoStories();
	let refused = 0;
	const w = workspaces(gitWith((request) => (request.argv.includes("--prune") && refused++ < 2 ? Promise.resolve({ code: 1, stdout: "", stderr: "error: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2", timedOut: false }) : exec(request))));
	await w.prepare(ws);
	expect(refused).toBe(3);
});
