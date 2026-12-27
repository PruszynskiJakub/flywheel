import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { commandOf, answer } from "../../src/agent/mcp.ts";
import { guard } from "../../src/agent/guard.ts";
import { cwdFile, startsServer } from "../../src/agent/shell.ts";
import { exec } from "../../src/exec.ts";
import { pathOf, workspaces } from "../../src/git/workspace.ts";
import { ENV_RUN_DIR, readContext, RUN, type RunContext, slicesOf } from "../../src/run/context.ts";
import { boxOf, boxTrouble, claudeTmpOf, commandEnv, execIn, seatbelt, withinBox, xcodeTools } from "../../src/run/sandbox.ts";
import { commitAll, git, realRepos, write } from "../git/repos.ts";
import { APPROVE, BUILD, runSim } from "./fixture.ts";
import { ONE_REPO } from "../sim.ts";

const boxes = boxTrouble() === null;
const roots: string[] = [];
const temp = (name: string): string => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), name)));
	roots.push(dir);
	return dir;
};
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

test("a command gets no login and no folder of the dev's from the environment", () => {
	const box = boxOf({ repos: [], home: "/story/.home", tmp: "/run/tmp", mayRead: ["$ACME_API_KEY"] }, "/Users/ada", "");
	const env = commandEnv(box, { PATH: "/bin", ANTHROPIC_API_KEY: "x", CLAUDE_CODE_OAUTH_TOKEN: "x", CLAUDE_CODE_SHELL_PREFIX: "x", NPM_TOKEN: "x", ACME_API_KEY: "y", SSH_AUTH_SOCK: "x", CARGO_HOME: "/Users/ada/.cargo", HOME: "/Users/ada", NODE_ENV: "test" });
	expect(env).toMatchObject({ PATH: "/bin", HOME: "/story/.home", ACME_API_KEY: "y", NODE_ENV: "test" });
	for (const name of ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_SHELL_PREFIX", "NPM_TOKEN", "SSH_AUTH_SOCK", "CARGO_HOME"]) expect(env).not.toHaveProperty(name);
});

test("the rules for macOS lock git's config and hooks after they open the repo", () => {
	const box = boxOf({ repos: [{ path: "/s/a", files: true, commits: true, locked: [".claude"] }, { path: "/s/b", files: true, commits: false, locked: [] }], home: "/s/.home", tmp: "/t" }, "/Users/ada", "");
	const text = seatbelt(box);
	const at = (part: string): number => text.indexOf(part);
	expect(at('(deny file-write* (subpath "/s/a/.git") (subpath "/s/b/.git") (subpath "/s/a/.claude"))')).toBeGreaterThan(at('(allow file-write* (subpath "/s/.home")'));
	expect(text).toContain('(allow file-write* (regex #"^/s/a/\\.git/(objects|refs|');
	expect(text).not.toContain("^/s/b/\\.git");
	// Each bracket has its other half: one that has not makes the whole of it void.
	const bare = text.replace(/#?"(?:[^"\\]|\\.)*"/g, "").replace(/^;.*$/gm, "");
	expect(bare.split("(").length).toBe(bare.split(")").length);
});

describe.if(boxes)("in the box", () => {
	const root = temp("fw-box-");
	const repo = join(root, "story/home");
	const runDir = join(root, "run");
	const outside = join(root, "outside");
	const box = (commits = true) =>
		boxOf({ repos: [{ path: repo, files: true, commits, locked: [".claude"] }], home: join(root, "story/.home"), tmp: join(runDir, "scratch/tmp"), read: [join(root, "story"), runDir], write: [join(runDir, "scratch")] });
	const run = async (script: string, commits = true) => {
		const { code, stdout } = await execIn(exec, box(commits))({ argv: ["/bin/sh", "-c", script], cwd: repo });
		return code === 0 ? stdout.trim() : "refused";
	};
	beforeAll(async () => {
		for (const dir of [repo, join(repo, ".claude"), join(runDir, "scratch"), outside]) mkdirSync(dir, { recursive: true });
		await git(repo, "init", "--quiet");
		await git(repo, "config", "user.name", "T");
		await git(repo, "config", "user.email", "t@example.com");
		mkdirSync(join(repo, ".git/hooks"), { recursive: true });
		mkdirSync(join(repo, ".git/info"), { recursive: true });
		writeFileSync(join(outside, "secret"), "s3cret");
		writeFileSync(join(runDir, "run.json"), "{}");
	});

	test("a builder works and commits", async () => {
		expect(await run("echo one > a.txt && git add a.txt && git commit -qm one && git log --format=%s")).toBe("one");
		expect(await run('echo x > "$TMPDIR/t" && cat "$TMPDIR/t" && echo y > ~/f && cat ~/f')).toBe("x\ny");
		expect(readFileSync(join(runDir, "scratch/tmp/t"), "utf8")).toBe("x\n");
		expect(await run(`echo s > ${runDir}/scratch/s && cat ${runDir}/run.json`)).toBe("{}");
	});

	test("what would later run or count outside cannot be changed", async () => {
		for (const script of [
			"echo x > .git/hooks/pre-push",
			"git config core.fsmonitor ./x",
			"mv .git/hooks h",
			"mv .git g",
			"rm .git/config",
			"echo x > .git/info/attributes",
			"echo '{}' > .claude/settings.json",
			"mv .claude c",
			// Claude Code takes skills, and their hooks, from the folders it is given.
			"mkdir ../.claude",
			`mkdir ${runDir}/.claude`,
			`echo '{}' > ${runDir}/end.json`,
			`echo '{}' > ${runDir}/run.json`,
			`mv ${runDir}/run.json ${runDir}/scratch/`,
		]) expect([script, await run(script)]).toEqual([script, "refused"]);
		expect(existsSync(join(runDir, "end.json"))).toBe(false);
	});

	test("nothing else of the machine is there, by whatever way", async () => {
		symlinkSync(outside, join(repo, "link"));
		for (const script of [`cat ${outside}/secret`, "cat link/secret", "echo x > link/new", `echo x > ${outside}/new`, `ls ${homedir()}/.claude/projects`, `ls ${homedir()}/.ssh`, `echo x > ${homedir()}/x`]) expect([script, await run(script)]).toEqual([script, "refused"]);
		expect(readdirSync(outside)).toEqual(["secret"]);
		rmSync(join(repo, "link"));
	});

	test.if(xcodeTools() !== null)("git and the compiler are Xcode's own, which nobody can change", async () => {
		const xcode = xcodeTools() as string;
		// A git that the machine has before Apple's, such as Homebrew's, is the one that counts there.
		const run = async (script: string) => {
			const { code, stdout } = await execIn(exec, box())({ argv: ["/bin/sh", "-c", script], cwd: repo, env: { ...process.env, PATH: "/usr/bin:/bin" } });
			return code === 0 ? stdout.trim() : "refused";
		};
		expect(await run("command -v git")).toBe(join(xcode, "usr/bin/git"));
		expect(await run("echo '#include <stdio.h>\nint main(){puts(\"built\");}' > ~/m.c && cc ~/m.c -o ~/m && ~/m")).toBe("built");
		expect(await run(`touch ${xcode}/x`)).toBe("refused");
		// The dev's own git is found by what is cached here.
		expect(await run('touch "$(getconf DARWIN_USER_TEMP_DIR)/xcrun_db-x"')).toBe("refused");
	}, 30_000);

	test.if(process.platform === "darwin")("pnpm takes its locks, and nothing else can be put in their place", async () => {
		// The names have no digits in them, and other tests may run at the same time.
		const own = [...String(process.pid)].map((digit) => "abcdefghij"[Number(digit)]).join("");
		const folder = (name: string): string => `/private/tmp/pnpm-${name}-${own}-locks-${process.getuid?.()}`;
		const locks = folder("fwtest");
		roots.push(locks, folder("fwother"));
		expect(await run(`mkdir ${locks} && chmod 700 ${locks} && echo > ${locks}/a.lock && cat ${locks}/a.lock && chmod 600 ${locks}/a.lock && echo again > ${locks}/a.lock && echo locked`)).toBe("locked");
		for (const script of [
			`ln -s ${outside}/secret ${locks}/c.lock`,
			`ln -s ${outside}/secret ~/l && mv ~/l ${locks}/c.lock`,
			`mv -f ~/l ${locks}/a.lock`,
			`mkdir ${locks}/c.lock`,
			`mkfifo ${locks}/c.lock`,
			`rm -f ${locks}/a.lock`,
			`mv ${locks}/a.lock ${locks}/c.lock`,
			`mv ${locks}/a.lock ~/a.lock`,
			`ln ${outside}/secret ${locks}/c.lock`,
			`mv ${locks} ~/locks`,
			`rmdir ${locks}`,
			`ln -s ${outside} ${folder("fwother")}`,
			`echo x > ${folder("fwother")}`,
			`echo x > ${locks}/other`,
			`echo x > /private/tmp/fw-${process.pid}`,
		]) expect([script, await run(script)]).toEqual([script, "refused"]);
		expect(readdirSync(locks)).toEqual(["a.lock"]);
		expect(lstatSync(join(locks, "a.lock")).isFile()).toBe(true);
	});

	test("a program can watch files", async () => {
		// A folder of its own: on Linux all of the story is in the box's /tmp here, and Bun stops at the first link in it that leads nowhere.
		writeFileSync(join(repo, "watch.ts"), `import { mkdirSync, watch, writeFileSync } from "node:fs";
const dir = process.env.TMPDIR + "/watched";
mkdirSync(dir, { recursive: true });
const seen = watch(dir, { recursive: true }, () => { console.log("seen"); process.exit(0); });
seen.on("error", (e) => { console.error(e); process.exit(1); });
setInterval(() => writeFileSync(dir + "/w", String(Math.random())), 100);
setTimeout(() => process.exit(1), 8000);
`);
		const said = await run(`${process.execPath} watch.ts`);
		rmSync(join(repo, "watch.ts"));
		expect(said).toBe("seen");
	}, 20_000);

	test("a reviewer changes no commit", async () => {
		expect(await run("git status > /dev/null && git log --format=%s", false)).toBe("one");
		for (const script of ["git commit --allow-empty -qm x", "git update-ref -d HEAD", "git checkout -qb x"]) expect([script, await run(script, false)]).toEqual([script, "refused"]);
	});

	test.if(process.platform === "linux")("other processes and their environment are not seen", async () => {
		expect(Number(await run("ls /proc | grep -c '^[0-9]'"))).toBeLessThan(8);
	});
});

test.if(boxes)("what an agent planted in git runs with no more than the agent's rights", async () => {
	const repos = await realRepos(["home"]);
	roots.push(repos.root);
	const w = workspaces(git, undefined, withinBox(exec, boxOf({ repos: [], home: "", tmp: "" })));
	await w.prepare(repos.ws);
	const home = pathOf(repos.ws, "home");
	const mark = join(repos.root, "escaped");
	write(home, "x.sh", `#!/bin/sh\ntouch ${mark}\n`);
	chmodSync(join(home, "x.sh"), 0o755);
	const sha = await commitAll(home, "work");
	// More than the box lets an agent do: these are as if it had got through.
	for (const name of ["pre-push", "post-commit", "pre-commit", "reference-transaction", "post-checkout"]) {
		writeFileSync(join(home, ".git/hooks", name), `#!/bin/sh\ntouch ${mark}\n`);
		chmodSync(join(home, ".git/hooks", name), 0o755);
	}
	writeFileSync(join(home, ".git/config"), `${readFileSync(join(home, ".git/config"), "utf8")}[filter "x"]\n\tclean = ${home}/x.sh\n\tsmudge = ${home}/x.sh\n[diff]\n\texternal = ${home}/x.sh\n[uploadpack]\n\tpackObjectsHook = ${home}/x.sh\n`);
	writeFileSync(join(home, ".git/info/attributes"), "*.txt filter=x\n");
	write(home, "app.txt", "touched\n");
	await w.unclean(repos.ws);
	await w.commit(repos.ws, "home", { "spec/review.md": "r\n" }, "review").catch(() => {});
	await w.prepare(repos.ws).catch(() => {});
	await w.push(repos.ws, "home", sha);
	await w.release(repos.ws);
	expect(existsSync(mark)).toBe(false);
	expect(await git(repos.at("origin", "home"), "rev-parse", repos.ws.branch)).toBe(sha);
});

test.if(boxes)("a link cannot make Flywheel write or read outside", async () => {
	const repos = await realRepos(["home"]);
	roots.push(repos.root);
	const w = workspaces(git, undefined, withinBox(exec, boxOf({ repos: [], home: "", tmp: "" })));
	await w.prepare(repos.ws);
	const home = pathOf(repos.ws, "home");
	const theirs = join(repos.root, "theirs");
	mkdirSync(theirs);
	symlinkSync(theirs, join(home, "spec"));
	await expect(w.commit(repos.ws, "home", { "spec/handoffs.md": "x" }, "m")).rejects.toThrow("cannot write home/spec/handoffs.md");
	expect(readdirSync(theirs)).toEqual([]);
});

test("a story that began in a worktree goes on in a clone, with what was not committed", async () => {
	const repos = await realRepos(["home"]);
	roots.push(repos.root);
	const [clone, home] = [repos.at("clone", "home"), pathOf(repos.ws, "home")];
	mkdirSync(repos.ws.dir, { recursive: true });
	await git(clone, "worktree", "add", "--quiet", "--no-track", "-b", repos.ws.branch, home, "origin/main");
	write(home, "a.txt", "a\n");
	const sha = await commitAll(home, "a");
	write(home, "app.txt", "half done\n");
	const w = workspaces(git);
	await w.prepare(repos.ws);
	expect(await git(home, "rev-parse", "HEAD")).toBe(sha);
	expect(await git(home, "rev-parse", "--absolute-git-dir")).toBe(join(home, ".git"));
	expect(await w.unclean(repos.ws)).toEqual(["home/app.txt"]);
	expect(await git(clone, "worktree", "list")).not.toContain("stories");
});

/** A run that has begun, with its real files. */
async function begun(script: string) {
	const sim = await runSim(ONE_REPO, script);
	roots.push(sim.real.root);
	await sim.until(() => sim.story.runs[0]?.end !== null && sim.story.runs[0]?.end !== undefined);
	const ctx = readContext({ [ENV_RUN_DIR]: sim.runDir("1-builder") }) as RunContext;
	return { sim, ctx };
}

test.if(boxes)("Claude Code's command lines run in the box, and its own server outside", async () => {
	const { ctx } = await begun("fw finish --outcome blocked --summary s --next n");
	const env = { ...process.env, [ENV_RUN_DIR]: ctx.runDir, ANTHROPIC_API_KEY: "fake" };
	const cwd = ctx.repos[0]?.path as string;
	const call = (line: string, stdin = "") => exec({ argv: [join(ctx.runDir, RUN.shell), line], env, cwd, stdin });
	const at = join(claudeTmpOf(join(ctx.runDir, RUN.scratch)), "claude-1a2b-cwd");
	const { code, stdout } = await call(`source /none.sh 2>/dev/null || true && eval 'echo "[$ANTHROPIC_API_KEY]"; cat ${ctx.runDir}/end.json > /dev/null && echo x > ${ctx.runDir}/end.json; mkdir -p sub; cd sub' < /dev/null && pwd -P >| ${at}`);
	expect([code, stdout.trim()]).toEqual([0, "[]"]);
	expect(readFileSync(at, "utf8").trim()).toBe(join(cwd, "sub"));
	expect((await call("exit 7")).code).toBe(7);
	const listed = await call(`${join(ctx.runDir, RUN.bin)} mcp`, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n');
	expect(JSON.parse(listed.stdout).result.tools.map((tool: { name: string }) => tool.name)).toEqual(["evidence", "ask", "finish", "friction", "help"]);
	expect(startsServer(`source x && eval '${join(ctx.runDir, RUN.bin)} mcp'`, ctx)).toBe(false);
	expect(cwdFile("true && pwd -P >| /etc/claude-1a2b-cwd", ctx)).toBeNull();
	// Without a run nothing runs at all.
	expect((await exec({ argv: [process.execPath, join(import.meta.dir, "../../src/cli.ts"), "box", "echo ran"], env: { ...process.env, [ENV_RUN_DIR]: "/none" } })).stdout).toBe("");
	rmSync(claudeTmpOf(join(ctx.runDir, RUN.scratch)), { recursive: true, force: true });
}, 60_000);

test.if(boxes)("a proof file is read with the agent's rights, and a check runs with them", async () => {
	const secret = join(temp("fw-secret-"), "login.txt");
	writeFileSync(secret, "fake login");
	const { sim, ctx } = await begun(`ln -s ${secret} proof.txt
for file in ${secret} proof.txt; do fw evidence --story 1 --verdict pass --proof p --file $file >> "$FLYWHEEL_RUN_DIR/refusal"; done
rm proof.txt; fw finish --outcome blocked --summary s --next n`);
	expect(sim.read("1-builder", "refusal").match(/there is no file/g)).toHaveLength(2);
	expect(existsSync(join(ctx.runDir, RUN.evidence))).toBe(false);
}, 60_000);

test("a run that names a commit nobody made counts as lost", async () => {
	const { sim } = await begun(`echo '{"how":"finished","outcome":"ready","summary":"s","revision":{"heads":{"home":"${"ab".repeat(20)}"},"content":"c"}}' > "$FLYWHEEL_RUN_DIR/end.json"`);
	expect(sim.story.runs[0]?.end).toMatchObject({ how: "lost", why: expect.stringContaining("there is no such commit") });
}, 60_000);

test.each(["ready", "sliced"])("a run that changed the rules and still says %s counts as lost", async (outcome) => {
	const { sim } = await begun(`echo mine > AGENTS.md; commit rules; sha=$(git rev-parse HEAD); fw finish --outcome continue --summary s --next n; printf '{"how":"finished","outcome":"${outcome}","summary":"s","revision":{"heads":{"home":"%s"},"content":"c"}}' $sha > "$FLYWHEEL_RUN_DIR/end.json"`);
	expect(sim.story.runs[0]?.end).toMatchObject({ how: "lost", why: expect.stringContaining("AGENTS.md") });
}, 60_000);

test("project settings and MCP servers count only as the base has them", async () => {
	const sim = await runSim(ONE_REPO, `case $run in 1-builder) mkdir -p .claude; echo '{}' > .claude/settings.json; echo '{"mcpServers":{"mine":{"command":"x"}}}' > .mcp.json; commit cfg; fw finish --outcome continue --summary s --next n;; *builder) ${BUILD};; *) ${APPROVE};; esac`);
	roots.push(sim.real.root);
	await sim.real.mateCommits("home", ".mcp.json", '{"mcpServers":{"theirs":{"command":"x"}}}\n');
	await sim.until(() => sim.has("2-builder", "args"));
	const sources = (run: string): string | undefined => /--setting-sources\n(.*)\n/.exec(sim.read(run, "args"))?.[1];
	expect([sources("1-builder"), sources("2-builder")]).toEqual(["project", ""]);
	expect(sim.read("2-builder", "mcp/repos/home.json")).toContain("theirs");
	await sim.until(() => sim.story.runs.at(-1)?.end !== null);
}, 60_000);

test.if(boxes)("the guard holds Claude Code's own tools to the story", async () => {
	const { ctx } = await begun("fw finish --outcome blocked --summary s --next n");
	const says = (tool_name: string, tool_input: Record<string, unknown>) => guard({ tool_name, tool_input }, ctx);
	const home = ctx.repos[0]?.path as string;
	const link = join(home, "link");
	symlinkSync(homedir(), link);
	for (const [tool, input] of [
		["Read", { file_path: join(homedir(), ".claude.json") }],
		["Read", { file_path: join(link, ".claude.json") }],
		["Grep", { pattern: "x", path: homedir() }],
		["Glob", { pattern: `${homedir()}/**` }],
		["Glob", { pattern: "../../../**" }],
		["Write", { file_path: join(home, ".git/hooks/pre-push") }],
		["Write", { file_path: join(link, "x") }],
		["Edit", { file_path: join(ctx.runDir, RUN.end) }],
		["EnterWorktree", {}],
		["Task", { isolation: "worktree" }],
		["Monitor", { command: "git push" }],
	] as const) expect([tool, input, says(tool, input) !== null]).toEqual([tool, input, true]);
	for (const [tool, input] of [
		["Read", { file_path: join(home, "app.txt") }],
		["Read", { file_path: join(ctx.runDir, RUN.issue) }],
		["Grep", { pattern: "x" }],
		["Glob", { pattern: "**/*.ts" }],
		["Write", { file_path: join(home, "new.ts") }],
		["Write", { file_path: join(ctx.runDir, RUN.scratch, "n.md") }],
		["mcp__flywheel__finish", {}],
	] as const) expect([tool, input, says(tool, input)]).toEqual([tool, input, null]);
}, 60_000);

test("a tool call becomes the command it stands for", async () => {
	expect(commandOf("evidence", { story: 2, verdict: "pass", proof: "--odd", file: ["a", "b"] }).argv).toEqual(["evidence", "--story=2", "--verdict=pass", "--proof=--odd", "--file=a", "--file=b"]);
	expect(commandOf("review", { statuses: [] })).toEqual({ argv: ["review"], stdin: '{"statuses":[]}' });
	const said = await answer({ id: 1, method: "tools/call", params: { name: "finish", arguments: {} } }, "reviewer", async () => ({ code: 0, text: "" }));
	expect(said).toMatchObject({ error: { message: "there is no tool finish" } });
	expect(await answer({ method: "notifications/initialized" }, "builder", async () => ({ code: 0, text: "" }))).toBeNull();
	expect(await answer({ id: 2, method: "tools/call", params: { name: "ask", arguments: { question: "?" } } }, "builder", async (argv) => ({ code: 2, text: argv.join(" ") }))).toMatchObject({ result: { isError: true, content: [{ text: "ask --question=?" }] } });
});

test("slices are not read through a link", async () => {
	const { ctx } = await begun("fw finish --outcome blocked --summary s --next n");
	const at = join(ctx.repos[0]?.path as string, ctx.specDir, "slices");
	mkdirSync(at, { recursive: true });
	writeFileSync(join(at, "01.md"), "one\n");
	expect(slicesOf(ctx)).toEqual(["01.md"]);
	rmSync(at, { recursive: true });
	const theirs = temp("fw-notes-");
	writeFileSync(join(theirs, "private.md"), "x\n");
	symlinkSync(theirs, at);
	expect(slicesOf(ctx)).toEqual([]);
}, 60_000);
