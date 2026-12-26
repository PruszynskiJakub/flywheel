import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock, guard, hook, matchesGlob, type ToolCall } from "../../src/agent/guard.ts";
import { BUILTIN_PROTECTED, ENV_RUN_DIR, RUN, type RunContext } from "../../src/run/context.ts";

const repo = (name: string, path: string, writable = true) => ({ name, path, writable, clone: "/none", origin: null, wall: null, base: "main", own: [], checks: [], gitlab: null });
const ctx: RunContext = {
	run: "1-builder",
	story: "acme/app#42",
	role: "builder",
	title: "Login",
	issue: { repo: "acme/app", number: 42, url: "https://github.com/acme/app/issues/42" },
	runDir: "/h/state/runs/r1",
	earlier: [],
	dir: "/w",
	branch: "flywheel/42-x",
	home: "home",
	repos: [repo("home", "/w/slot-1")],
	specDir: ".agents/specs/42-x",
	spec: null,
	stories: [],
	wishes: [],
	protected: [...BUILTIN_PROTECTED, "infra/**"],
	sessionId: "s",
	startedAt: 0,
	deadline: 1,
	stallMinutes: 20,
};
const guardToolUse = (call: ToolCall, c: RunContext) => {
	const reason = guard(call, c);
	return reason === null ? { kind: "allow" as const } : { kind: "deny" as const, reason };
};
const reviewer: RunContext = { ...ctx, role: "reviewer" };

const write = (file_path: string, tool = "Write"): ToolCall => ({ tool_name: tool, tool_input: { file_path } });
const bash = (command: string): ToolCall => ({ tool_name: "Bash", tool_input: { command } });
const kind = (i: ToolCall, c = ctx) => guardToolUse(i, c).kind;

describe("matchesGlob", () => {
	test("** spans any depth including none; * stays in one segment", () => {
		expect(matchesGlob("AGENTS.md", "**/AGENTS.md")).toBe(true);
		expect(matchesGlob("a/b/AGENTS.md", "**/AGENTS.md")).toBe(true);
		expect(matchesGlob(".claude/settings.json", ".claude/**")).toBe(true);
		expect(matchesGlob(".agents/specs/42-x/spec.md", ".agents/specs/**/spec.md")).toBe(true);
		expect(matchesGlob(".agents/specs/42-x/notes.md", ".agents/specs/**/spec.md")).toBe(false);
		expect(matchesGlob("src/a.ts", "src/*.ts")).toBe(true);
		expect(matchesGlob("src/x/a.ts", "src/*.ts")).toBe(false);
		expect(matchesGlob("AGENTSXmd", "AGENTS.md")).toBe(false);
	});
});

describe("guardToolUse", () => {
	test("builder writes inside the worktree and run dir only", () => {
		expect(kind(write("/w/slot-1/src/a.ts"))).toBe("allow");
		expect(kind(write("src/a.ts", "Edit"))).toBe("allow");
		expect(kind(write("/h/state/runs/r1/notes.md"))).toBe("allow");
		expect(kind(write("/etc/passwd"))).toBe("deny");
		expect(kind(write("/w/slot-1/../slot-2/a.ts", "MultiEdit"))).toBe("deny");
		expect(kind({ tool_name: "NotebookEdit", tool_input: { notebook_path: "/elsewhere/n.ipynb" } })).toBe("deny");
	});

	test("builder never writes protected files", () => {
		for (const p of ["AGENTS.md", "pkg/CLAUDE.md", ".claude/settings.json", ".agents/flywheel.yaml", ".agents/specs/42-x/spec.md", ".agents/specs/42-x/handoffs.md", "infra/main.tf"]) {
			const d = guardToolUse(write(`/w/slot-1/${p}`), ctx);
			expect(d.kind).toBe("deny");
			if (d.kind === "deny") expect(d.reason).toContain("protected");
		}
		expect(kind(write("/w/slot-1/.agents/specs/42-x/notes.md"))).toBe("allow");
	});

	test("reviewer writes only in the run dir", () => {
		expect(kind(write("/w/slot-1/src/a.ts"), reviewer)).toBe("deny");
		expect(kind(write("/h/state/runs/r1/scratch.md"), reviewer)).toBe("allow");
	});

	test("bash: git push, gh and --no-verify are denied", () => {
		const push = guardToolUse(bash("git add . && git -C /w/slot-1 push origin HEAD"), ctx);
		expect(push.kind).toBe("deny");
		if (push.kind === "deny") expect(push.reason).toContain("Flywheel pushes for you");
		expect(kind(bash("gh pr create"))).toBe("deny");
		expect(kind(bash("cd api && glab mr create"))).toBe("deny");
		expect(kind(bash("echo $(gh auth token)"))).toBe("deny");
		expect(kind(bash("/usr/local/bin/gh issue list"))).toBe("deny");
		expect(kind(bash("git commit --no-verify -m x"))).toBe("deny");
		expect(kind(bash("git commit -m 'push the fix'"))).toBe("allow");
		expect(kind(bash("git log --oneline | grep push"))).toBe("allow");
		expect(kind(bash("bun test && ghost run"))).toBe("allow");
	});

	test("bash: the one gh command allowed reads an issue of the run's repo, for both roles", () => {
		for (const role of [ctx, reviewer]) {
			expect(kind(bash("gh issue view 42 --repo acme/app --comments"), role)).toBe("allow");
			expect(kind(bash("gh issue view https://github.com/acme/app/issues/7 --comments | head -50"), role)).toBe("allow");
			expect(kind(bash("gh issue view 42 -R ACME/app --json title,body,comments --jq .body"), role)).toBe("allow");
			expect(kind(bash("gh issue view 42 --repo=acme/app"), role)).toBe("allow");
		}
		const denied = guardToolUse(bash("gh issue view 42 --repo acme/app --web"), ctx);
		expect(denied.kind).toBe("deny");
		if (denied.kind === "deny") expect(denied.reason).toContain("`gh issue view 42 --repo acme/app --json title,body,comments`");
		expect(kind(bash("gh issue view 42"))).toBe("deny"); // no repo: gh would guess it from the folder
		expect(kind(bash("gh issue view 42 --repo other/app"))).toBe("deny");
		expect(kind(bash("gh issue view https://github.com/other/app/issues/7"))).toBe("deny");
		expect(kind(bash("gh issue view 42 --repo acme/app && gh issue comment 42 --body x"))).toBe("deny");
		expect(kind(bash("gh issue view 42 --repo acme/app > AGENTS.md"))).toBe("deny");
		expect(kind(bash("gh issue edit 42 --repo acme/app --add-label x"))).toBe("deny");
		expect(kind(bash("gh api repos/acme/app/issues/42"))).toBe("deny");
	});

	test("bash: writes to protected paths are denied best effort", () => {
		expect(kind(bash("echo hi > AGENTS.md"))).toBe("deny");
		expect(kind(bash("echo hi >> /w/slot-1/.claude/settings.json"))).toBe("deny");
		expect(kind(bash("cat x | tee .agents/flywheel.yaml"))).toBe("deny");
		expect(kind(bash("rm -f .agents/specs/42-x/review.md"))).toBe("deny");
		expect(kind(bash("cp /tmp/x .agents/specs/42-x/spec.md"))).toBe("deny");
		expect(kind(bash("sed -i '' s/a/b/ CLAUDE.md"))).toBe("deny");
		expect(kind(bash("cat AGENTS.md > notes.txt 2>&1"))).toBe("allow");
		expect(kind(bash("rm -rf dist"))).toBe("allow");
	});

	test("protected paths match whatever the letter case (macOS volumes ignore case)", () => {
		expect(kind(write("/w/slot-1/claude.md"))).toBe("deny");
		expect(kind(write("/w/slot-1/.Claude/settings.json"))).toBe("deny");
		expect(kind(write("/w/slot-1/.AGENTS/Specs/42-x/SPEC.md"))).toBe("deny");
		expect(kind(bash("echo x > Agents.md"))).toBe("deny");
	});

	test("bash: a folder that holds protected files cannot be removed, moved or checked out", () => {
		expect(kind(bash("rm -rf .claude"))).toBe("deny");
		expect(kind(bash("rm -rf .agents/specs"))).toBe("deny");
		expect(kind(bash("rm -rf .agents"))).toBe("deny");
		expect(kind(bash("rm -rf ."))).toBe("deny");
		expect(kind(bash("mv .claude /tmp/x"))).toBe("deny");
		expect(kind(bash("git checkout HEAD~1 -- .agents/specs/1-x/spec.md"))).toBe("deny");
		expect(kind(bash("git checkout HEAD~1 .agents/specs/1-x/spec.md"))).toBe("deny");
		expect(kind(bash("git restore --source HEAD~2 .claude"))).toBe("deny");
		// A command that goes on in the next line is one command.
		expect(kind(bash("rm \\\n  AGENTS.md"))).toBe("deny");
		expect(kind(bash("echo x > \\\nAGENTS.md"))).toBe("deny");
		expect(kind(bash("sed -i '' -e 's/a/b/' \\\n -e 's/c/d/' notes.md"))).toBe("allow");
		// Taking such a change back is what `finish` asks for.
		expect(kind(bash("git checkout origin/main -- AGENTS.md .claude/settings.json"))).toBe("allow");
		expect(kind(bash("git -C /w/slot-1 checkout origin/main -- AGENTS.md"))).toBe("allow");
		expect(kind(bash("git checkout origin/other -- AGENTS.md"))).toBe("deny");
		expect(kind(bash("git checkout origin/main -- AGENTS.md > CLAUDE.md"))).toBe("deny");
		expect(kind(bash("git rm -r .agents/specs"))).toBe("deny");
		expect(kind(bash("git checkout -- src/a.ts"))).toBe("allow");
		expect(kind(bash("cp /tmp/a.ts ."))).toBe("allow");
		expect(kind(bash("cp /tmp/settings.json .claude/"))).toBe("deny");
	});

	test("bash: cd is followed, also back out of a subshell", () => {
		expect(kind(bash("cd .claude && echo x > settings.json"))).toBe("deny");
		expect(kind(bash("cd /w/slot-1/.agents/specs/42-x; rm review.md"))).toBe("deny");
		expect(kind(bash("(cd /tmp) ; rm -rf .claude"))).toBe("deny");
		expect(kind(bash("cd src && echo x > a.ts"))).toBe("allow");
	});

	test("real files: an existing folder holding a nested AGENTS.md is protected; symlinks are followed", () => {
		const root = mkdtempSync(join(tmpdir(), "fw-hook-"));
		const wt = join(root, "wt");
		mkdirSync(join(wt, "pkg", "deep"), { recursive: true });
		writeFileSync(join(wt, "pkg", "deep", "AGENTS.md"), "rules");
		mkdirSync(join(wt, "src"), { recursive: true });
		mkdirSync(join(wt, ".claude"), { recursive: true });
		symlinkSync(join(wt, ".claude"), join(wt, "link"));
		const real: RunContext = { ...ctx, dir: root, repos: [repo("home", wt)], runDir: join(root, "run") };
		const b = (command: string) => guardToolUse({ ...bash(command), cwd: wt }, real).kind;
		expect(b("rm -rf pkg")).toBe("deny");
		expect(b("rm -rf src")).toBe("allow");
		expect(b("echo x > link/settings.json")).toBe("deny");
		expect(guardToolUse(write(join(wt, "link", "settings.json")), real).kind).toBe("deny");
	});

	test("reviewer: bash writes outside the run dir and state-changing git are denied", () => {
		expect(kind(bash("sed -i '' s/x/y/ src/a.ts"), reviewer)).toBe("deny");
		expect(kind(bash("echo x > src/a.ts"), reviewer)).toBe("deny");
		expect(kind(bash("git commit -am fix"), reviewer)).toBe("deny");
		expect(kind(bash("git reset --hard"), reviewer)).toBe("deny");
		expect(kind(bash("git stash"), reviewer)).toBe("deny");
		expect(kind(bash("echo note > /h/state/runs/r1/notes.md"), reviewer)).toBe("allow");
		expect(kind(bash("bun test > /dev/null 2>&1"), reviewer)).toBe("allow");
		expect(kind(bash("git diff HEAD~1 && git log --oneline"), reviewer)).toBe("allow");
		expect(kind(bash("git commit -am fix"))).toBe("allow");
	});

	// Shapes taken from reviewers' real commands that the guard used to deny (2.1 denials per review).
	test("reviewer: run-dir writes through variables, quotes and heredocs are allowed", () => {
		const ok = (c: string) => expect(guardToolUse(bash(c), reviewer)).toEqual({ kind: "allow" });
		ok("R=$FLYWHEEL_RUN_DIR; rm -rf $R/copy; mkdir -p $R/copy; echo done > $R/api.log");
		ok('export S="${FLYWHEEL_RUN_DIR}/main" && git clone -q /w/slot-1 $S > $S.log 2>&1');
		ok("D=/h/state/runs/r1\ncat > \"$D/probe.mjs\" <<'EOF'\nconst ok = items.every(e => e.click() > 0);\nEOF\nnode $D/probe.mjs");
		ok(`node -e 'document.querySelectorAll("a").forEach(e => e.click())' > /h/state/runs/r1/out.txt`);
		ok(`"$FLYWHEEL_BIN" agent friction --note "the guard reads > $R/x as a write into the worktree"`);
		ok("python3 - <<'PY'\nopen('src/a.ts','w').write('x')\nPY");
		ok("cd /h/state/runs/r1/copy && cat > probe.mjs <<'E'\nx\nE");
		ok("cd $FLYWHEEL_RUN_DIR/copy && git checkout -q main && git merge --no-ff topic");
		ok("git branch -a; git branch --contains HEAD; git worktree list; git stash list; git tag -l");
		ok("(cd /h/state/runs/r1/copy && sed -i '' s/a/b/ x.ts); git diff");
	});

	test("reviewer: writes the guard cannot place, or that land outside the run dir, are still denied", () => {
		const no = (c: string) => expect(kind(bash(c), reviewer)).toBe("deny");
		no("R=/w/slot-1; echo x > $R/src/a.ts");
		no("echo x > $UNKNOWN/a.ts");
		no("D=$(mktemp -d); echo x > $D/a");
		no("cd $FLYWHEEL_RUN_DIR; echo x > src/a.ts"); // cd may fail: then src/a.ts is the worktree's
		no("cd /h/state/runs/r1 && (cd /w/slot-1 && echo x > a.ts)");
		no("(cd /h/state/runs/r1/copy) && echo x > a.ts");
		no("cd $(git rev-parse --show-toplevel) && echo x > a.ts");
		no('bash -c "echo x > src/a.ts"');
		no("sh <<EOF\nrm -rf src\nEOF");
		no("eval 'rm src/a.ts'");
		no("git checkout -- src/a.ts");
		no("git -C /w/slot-1 checkout main");
		no("cd $FLYWHEEL_RUN_DIR/copy && git -C /w/slot-1 reset --hard");
		no("git branch topic; git branch -D old");
		no("git tag v1");
		no("git worktree add ../x");
		no('echo "$(rm -rf src)"');
	});

	test("cd into a folder that exists moves there even without &&", () => {
		const runDir = mkdtempSync(join(tmpdir(), "fw-run-"));
		mkdirSync(join(runDir, "copy"));
		const r: RunContext = { ...reviewer, runDir };
		expect(guardToolUse(bash(`cd ${runDir}/copy\necho x > a.ts`), r).kind).toBe("allow");
		expect(guardToolUse(bash(`cd ${runDir}/missing\necho x > a.ts`), r).kind).toBe("deny");
	});

	test("cd into a folder mkdir -p made earlier on the line moves there", () => {
		expect(kind(bash("cd /h/state/runs/r1; mkdir -p run/copy; cd run/copy; pnpm install > ../install.log 2>&1"), reviewer)).toBe("deny"); // first cd may fail
		expect(kind(bash("mkdir -p $FLYWHEEL_RUN_DIR/copy; cd $FLYWHEEL_RUN_DIR/copy; pnpm install > ../install.log 2>&1"), reviewer)).toBe("allow");
		expect(kind(bash("mkdir $FLYWHEEL_RUN_DIR/a/b; cd $FLYWHEEL_RUN_DIR/a/b; echo x > f"), reviewer)).toBe("deny"); // no -p: may fail
	});

	test("a denial names the file written, not a redirection or sed's script", () => {
		const r1 = guardToolUse(bash("cp $FLYWHEEL_RUN_DIR/probe.mjs copy_probe 2>/dev/null"), reviewer) as { reason: string };
		expect(r1.reason).toContain("/w/slot-1/copy_probe)");
		const r2 = guardToolUse(bash("sed -i '' 's/a > b/c/' src/page.tsx"), reviewer) as { reason: string };
		expect(r2.reason).toContain("/w/slot-1/src/page.tsx)");
	});

	test("builder: a variable that points at a protected path is still caught", () => {
		expect(kind(bash("A=AGENTS.md; echo x > $A"))).toBe("deny");
		expect(kind(bash("echo x > src/a.ts && cat <<EOF > AGENTS.md\nhi\nEOF"))).toBe("deny");
	});

	test("other tools are allowed", () => {
		expect(kind({ tool_name: "Read", tool_input: { file_path: "/etc/hosts" } })).toBe("allow");
	});
});


describe("a story of several repos", () => {
	const hub: RunContext = { ...ctx, repos: [repo("home", "/w/home"), repo("api", "/w/api"), repo("guide", "/w/guide", false)] };
	const says = (call: ToolCall) => guard(call, hub);

	test("changes land in writable repos only", () => {
		expect(says(write("/w/api/src/a.py"))).toBeNull();
		expect(says(write("/w/guide/README.md"))).toContain("only read");
		expect(says(bash("cd /w/guide && echo x > a"))).toContain("only read");
		expect(says(bash("cp a.txt ../guide/a.txt"))).toContain("only read");
		expect(says(write("/w/api/AGENTS.md"))).toContain("protected");
	});

	test("the story folder and what is above it cannot be removed", () => {
		expect(says(bash("rm -rf /w"))).toContain("holds every repo");
		expect(says(bash("cd .. && rm -rf ."))).toContain("holds every repo");
	});
});

test("a path through a symlink from outside is still the repo's", () => {
	const root = mkdtempSync(join(tmpdir(), "fw-link-"));
	mkdirSync(join(root, "story", "home"), { recursive: true });
	symlinkSync(join(root, "story"), join(root, "shortcut"));
	const linked: RunContext = { ...ctx, dir: join(root, "story"), repos: [repo("home", join(root, "story", "home"))] };
	expect(guard(bash(`echo x > ${root}/shortcut/home/AGENTS.md`), linked)).toContain("protected");
});

test("neither role writes the records it is judged by", () => {
	for (const c of [ctx, reviewer]) {
		for (const file of ["end.json", "evidence.jsonl", "review.json", "run.json", "claude-settings.json", "started/process", "skills/skills/x/SKILL.md"]) {
			expect(guard(write(`${ctx.runDir}/${file}`), c)).toContain("record Flywheel keeps");
			expect(guard(bash(`echo '{}' > $FLYWHEEL_RUN_DIR/${file}`), c)).toContain("record Flywheel keeps");
		}
		expect(guard(bash("rm -rf $FLYWHEEL_RUN_DIR"), c)).not.toBeNull();
		expect(guard(bash("echo x > $FLYWHEEL_RUN_DIR/notes.md"), c)).toBeNull();
	}
});

test("a variable filled by a command is unknown, not empty", () => {
	for (const fill of ["out=$(mktemp -d)/story.txt", "out=`mktemp`", "out=$(mktemp -d)"]) {
		expect(guard(bash(`${fill}\necho hi > $out`), ctx)).toBeNull();
		expect(guard(bash(`${fill}; rm $out`), ctx)).toBeNull();
		// The reviewer has to say where it writes.
		expect(guard(bash(`${fill}\necho hi > $out`), reviewer)).toContain("cannot tell where");
	}
	expect(guard(bash("out=AGENTS.md\necho hi > $out"), ctx)).toContain("protected");
	expect(guard(bash("out=\nrm -rf ./$out"), ctx)).toContain("protected");
});

test("without an issue, gh is denied altogether", () => {
	expect(guard(bash("gh issue view 42 --repo acme/app"), { ...ctx, issue: null })).not.toBeNull();
});

describe("hook", () => {
	const runDir = mkdtempSync(join(tmpdir(), "fw-hook-run-"));
	writeFileSync(join(runDir, RUN.context), JSON.stringify({ ...ctx, runDir }));
	const env = { [ENV_RUN_DIR]: runDir };
	const decision = (stdin: string, e: Record<string, string> = env) => {
		const out = hook("pre-tool-use", stdin, e);
		return out === "" ? "allow" : JSON.parse(out).hookSpecificOutput.permissionDecision;
	};

	test("prints nothing to allow and Claude Code's JSON to deny, and shows life", () => {
		expect(decision(JSON.stringify(bash("ls")))).toBe("allow");
		expect(decision(JSON.stringify(bash("git push")))).toBe("deny");
		expect(Bun.file(join(runDir, RUN.activity)).size).toBe(0);
	});

	test("denies what it cannot read", () => {
		expect(decision("{not json")).toBe("deny");
		expect(decision(JSON.stringify({ tool_input: {} }))).toBe("deny");
		expect(decision(JSON.stringify(bash("ls")), {})).toBe("deny");
		expect(decision(JSON.stringify(bash("ls")), { [ENV_RUN_DIR]: "/nowhere" })).toBe("deny");
	});
});

test("neither role has a login printed", () => {
	for (const c of [ctx, reviewer]) {
		for (const command of ["security find-generic-password -s 'gh:github.com' -w", "/usr/bin/security dump-keychain", "printf 'host=github.com' | git credential fill", "git credential-osxkeychain get", "docker-credential-desktop list", "cat ~/.config/gh/hosts.yml"]) expect(guard(bash(command), c)).toContain("shows a login");
		expect(guard({ tool_name: "Read", tool_input: { file_path: "/Users/a/.config/gh/hosts.yml" } }, c)).toContain("shows a login");
		expect(guard(bash("security find-identity -v; git config credential.helper; grep -r security src"), c)).toBeNull();
	}
});

test("an agent is told every few minutes how much time it has; its subagents are not", () => {
	const runDir = mkdtempSync(join(tmpdir(), "fw-clock-"));
	const minute = 60_000;
	writeFileSync(join(runDir, RUN.context), JSON.stringify({ ...ctx, runDir, startedAt: 0, deadline: 90 * minute }));
	const at = (minutes: number, stdin = "{}") => clock(stdin, { [ENV_RUN_DIR]: runDir }, minutes * minute);
	expect(at(4)).toBe("");
	expect(at(6, '{"agent_id":"sub"}')).toBe("");
	expect(JSON.parse(at(6))).toEqual({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "Flywheel's clock: 6 minutes used, 84 left." } });
	expect(at(10)).toBe("");
	expect(at(11)).toContain("11 minutes used, 79 left");
	expect(at(95)).toContain("0 left");
	expect(clock("not json", { [ENV_RUN_DIR]: runDir }, 200 * minute)).toBe("");
});
