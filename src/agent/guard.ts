import { type CommandLine, expandVars, noteAssignments, parseCommandLine, SHELLS, unresolved } from "./command-line.ts";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ENV_RUN_DIR, ENV_SCRATCH, homeOf, readContext, RUN, type RunContext, scratchOf } from "../run/context.ts";
import { realish, shows } from "../run/sandbox.ts";
import { savedOutputs, taskOutputs } from "./shell.ts";

/** What Claude Code sends a PreToolUse hook. */
export interface ToolCall {
	readonly tool_name: string;
	readonly tool_input: Readonly<Record<string, unknown>>;
	readonly cwd?: string;
}

/** Null allows the call; a string denies it and says what to do instead. */
export type Denial = string | null;

/** One repo as the path checks see it. */
interface Root {
	readonly worktree: string;
	readonly protected: readonly string[];
}

function globToRegExp(glob: string): RegExp {
	let re = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i] as string;
		if (c === "*" && glob[i + 1] === "*") {
			i++;
			if (glob[i + 1] === "/") {
				i++;
				re += "(?:.*/)?"; // "**/" spans zero or more folders
			} else {
				re += ".*";
			}
		} else if (c === "*") re += "[^/]*";
		else if (c === "?") re += "[^/]";
		else re += /[.+^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
	}
	return new RegExp(`^${re}$`);
}

/** Minimal glob: "**" any depth, "*" within one segment. Path relative to worktree. */
export function matchesGlob(path: string, glob: string): boolean {
	const clean = path.replace(/\\/g, "/").replace(/^\.\//, "");
	return globToRegExp(glob).test(clean);
}

const isDir = (path: string): boolean => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

const within = (dir: string, path: string): boolean => {
	const d = resolve(dir);
	return path === d || path.startsWith(d.endsWith(sep) ? d : d + sep);
};

const PROTECTED_HINT = "Flywheel and the dev own it. If it needs a change, say so with the `friction` or `ask` tool.";

/**
 * Worktree-relative path in lower case, or null when outside the worktree. Compared in lower case
 * because macOS volumes ignore case by default: `.Claude/settings.json` is `.claude/settings.json`.
 */
function relFolded(abs: string, ctx: Root): string | null {
	const wt = realish(ctx.worktree).toLowerCase();
	const p = realish(abs).toLowerCase();
	if (p !== wt && !p.startsWith(wt.endsWith(sep) ? wt : wt + sep)) return null;
	return relative(wt, p).split(sep).join("/");
}

/** The protected glob a worktree path falls under, or null. */
export function protectedGlob(abs: string, ctx: Root): string | null {
	const rel = relFolded(abs, ctx);
	if (rel === null) return null;
	return ctx.protected.find((g) => matchesGlob(rel, g.toLowerCase())) ?? null;
}

/** Folder segments of a glob before its first wildcard, e.g. ".claude/**" -> ".claude". */
function literalPrefix(glob: string): string {
	const out: string[] = [];
	for (const segment of glob.split("/")) {
		if (/[*?]/.test(segment)) break;
		out.push(segment);
	}
	return out.join("/");
}

const SKIP_WALK = new Set([".git", "node_modules"]);
const WALK_LIMIT = 20_000;

/** Some existing path under dir (relative to the worktree, lower case) matches glob. Over the limit counts as a match. */
function treeHolds(dirAbs: string, relDir: string, glob: string): boolean {
	if (!existsSync(dirAbs)) return false;
	try {
		if (!statSync(dirAbs).isDirectory()) return false;
	} catch {
		return false;
	}
	const g = glob.toLowerCase();
	let seen = 0;
	const stack: [string, string][] = [[dirAbs, relDir]];
	while (stack.length > 0) {
		const [abs, rel] = stack.pop() as [string, string];
		let entries: import("node:fs").Dirent[];
		try {
			entries = readdirSync(abs, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			if (++seen > WALK_LIMIT) return true;
			const childRel = (rel === "" ? e.name : `${rel}/${e.name}`).toLowerCase();
			if (matchesGlob(childRel, g)) return true;
			if (e.isDirectory() && !SKIP_WALK.has(e.name)) stack.push([join(abs, e.name), childRel]);
		}
	}
	return false;
}

/**
 * The protected glob a write to abs could touch: abs itself, or (for a folder that is removed, moved
 * or checked out as a whole) anything under it. The worktree root covers everything.
 */
function protectedTree(abs: string, ctx: Root): string | null {
	const exact = protectedGlob(abs, ctx);
	if (exact !== null) return exact;
	const rel = relFolded(abs, ctx);
	if (rel === null) return null;
	if (rel === "") return ctx.protected[0] ?? null;
	for (const glob of ctx.protected) {
		const prefix = literalPrefix(glob.toLowerCase());
		if (prefix === rel || prefix.startsWith(`${rel}/`)) return glob;
		// rel is inside the glob's literal part, or the glob starts with a wildcard: look at what is there
		if ((prefix === "" || rel.startsWith(`${prefix}/`)) && treeHolds(abs, rel, glob)) return glob;
	}
	return null;
}

const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

type Place = { readonly name: string; readonly root: Root } | { readonly denied: string } | null;

/** Which of the story's repos a path falls in, seen through symlinks and letter case. Null: none of them. */
function placeOf(abs: string, ctx: RunContext): Place {
	const real = realish(abs).toLowerCase();
	for (const repo of ctx.repos) {
		if (!within(realish(repo.path).toLowerCase(), real)) continue;
		if (!repo.writable) return { denied: `${repo.name}/ is only read in this story: change nothing in it.` };
		return { name: repo.name, root: { worktree: repo.path, protected: ctx.protected } };
	}
	// The folder itself, or one above it: removing or moving that takes every repo along.
	if (within(real, realish(ctx.dir).toLowerCase())) return { denied: `${abs} holds every repo of the story, so it cannot be written, moved or removed.` };
	return null;
}

function guardWrite(call: ToolCall, ctx: RunContext): Denial {
	const target = call.tool_input.file_path ?? call.tool_input.notebook_path;
	if (typeof target !== "string" || target === "") return `${call.tool_name} needs a file path; give the absolute path of the file to write.`;
	const abs = resolve(call.cwd ?? homeOf(ctx).path, target);
	if (within(realish(ctx.runDir), realish(abs))) return changesRun(abs, ctx);
	if (inTmp(abs, ctx)) return null;
	if (ctx.role === "reviewer") return `The reviewer writes nothing in the repo. Put scratch notes in ${scratchOf(ctx)} and submit your review with the \`review\` tool.`;
	const place = placeOf(abs, ctx);
	if (place === null) return `${abs} is outside the story's repos. Write only inside ${ctx.repos.filter((r) => r.writable).map((r) => r.path).join(", ")} (or the scratch folder ${scratchOf(ctx)}).`;
	if ("denied" in place) return place.denied;
	if (relative(realish(place.root.worktree), realish(abs)).split(sep).some((part) => part.toLowerCase() === ".git")) return `${abs} belongs to git. Use git commands; its config and hooks stay as they are.`;
	const glob = protectedGlob(abs, place.root);
	return glob === null ? null : `${place.name}/${relative(place.root.worktree, abs)} is protected (${glob}); ${PROTECTED_HINT}`;
}

const RECORDS = new Set<string>([RUN.context, RUN.end, RUN.evidence, RUN.review, RUN.friction, RUN.activity, RUN.clock, RUN.started, RUN.settings, RUN.pi, RUN.bin, RUN.launch, RUN.rules, RUN.sandbox, RUN.npmrc, RUN.checks, RUN.checkList, RUN.shell, RUN.issue, RUN.mcp, RUN.ci, RUN.log, RUN.prompt, RUN.system, RUN.skills]);

/** The folder for temporary files of the run's commands. */
const inTmp = (abs: string, ctx: RunContext): boolean => ctx.box != null && within(realish(ctx.box.tmp), realish(abs));

/** The run's folder is free for scratch files, but not the records code keeps there: they are how a run is judged. */
function changesRun(abs: string, ctx: RunContext): Denial {
	const rel = relative(realish(ctx.runDir), realish(abs));
	const top = rel.split(sep)[0] ?? "";
	return rel === "" || RECORDS.has(top.toLowerCase()) ? `${abs} is a record Flywheel keeps. Use the Flywheel tools; put scratch files in ${scratchOf(ctx)}.` : null;
}

const LOGIN = "That shows a login of the dev's, and what you read ends up in a log and with the model. Work without it. If the story needs it, use the `ask` tool.";

/** Commands that print a login from the keychain. Files with one are kept from the agent by macOS (run/credentials.ts). */
function showsLogin({ name, args }: { readonly name: string; readonly args: readonly string[] }, git: GitCall | null): boolean {
	if (name === "security") return args.some((arg) => /^(find-(generic|internet)-password|dump-keychain|export)$/.test(arg));
	return name.startsWith("docker-credential-") || name.startsWith("git-credential") || (git?.sub.startsWith("credential") ?? false);
}

/** Logins that macOS cannot keep from them without a sandbox: `gh`'s when there is no keychain, as agents need `gh`, and pi's, as pi does. */
const OPEN_LOGIN = /\bgh\/hosts\.yml\b|\.pi\/agent\/auth\.json\b/i;

/** Words of a shell command, quotes stripped; good enough for a best-effort guard. */
function words(segment: string): string[] {
	const out: string[] = [];
	for (const m of segment.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3] ?? "");
	return out;
}

/** Simple commands of a command line: split on ; & | newlines, $( and backticks. */
function segments(command: string): string[] {
	return command
		.split(/\n|;|&&|\|\||\||&|\$\(|`|\(|\)/)
		.map((s) => s.trim())
		.filter((s) => s !== "");
}

const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const PREFIXES = new Set(["sudo", "command", "exec", "env", "time", "nohup", "xargs", "builtin"]);

/** The command word and its args, skipping env assignments and wrappers like `env` or `sudo`. */
function commandOf(segment: string): { name: string; args: string[] } | null {
	const w = words(segment);
	let i = 0;
	while (i < w.length && (ASSIGNMENT.test(w[i] as string) || PREFIXES.has(w[i] as string))) i++;
	const name = w[i];
	if (name === undefined) return null;
	return { name: name.split("/").at(-1) ?? name, args: w.slice(i + 1) };
}

interface GitCall {
	readonly sub: string;
	/** Arguments after the subcommand. */
	readonly rest: readonly string[];
	/** Last -C <dir>, if any. */
	readonly dir: string | null;
}

/** git's subcommand, skipping global options (-C <dir>, -c <k=v>, --git-dir=...). */
function gitCall(args: readonly string[]): GitCall | null {
	let dir: string | null = null;
	for (let i = 0; i < args.length; i++) {
		const a = args[i] as string;
		if (a === "-C" || a === "-c" || a === "--git-dir" || a === "--work-tree" || a === "--namespace") {
			if (a === "-C") dir = args[i + 1] ?? null;
			i++;
			continue;
		}
		if (a.startsWith("-")) continue;
		return { sub: a, rest: args.slice(i + 1), dir };
	}
	return null;
}

/** git subcommands that change the repo or the worktree. The reviewer may run none of them. */
const GIT_MUTATING = new Set([
	"commit", "reset", "checkout", "switch", "merge", "rebase", "stash", "add", "rm", "mv", "restore", "apply", "cherry-pick",
	"revert", "clean", "am", "pull", "update-index", "worktree", "tag", "branch", "notes", "replace", "filter-branch",
]);

/** Forms of otherwise state-changing git subcommands that only list: `git branch -a`, `git worktree list`, `git stash list`. */
function onlyLists(call: GitCall): boolean {
	const flags = call.rest.filter((a) => a.startsWith("-"));
	const operands = call.rest.filter((a) => !a.startsWith("-"));
	const listing = flags.some((f) => f === "-l" || f === "--list");
	switch (call.sub) {
		case "branch":
		case "tag": {
			const changing = /^(-[dDmMcCfuae]|--(delete|move|copy|force|set-upstream-to|unset-upstream|edit-description|annotate|sign|message|file)(=|$)|-[sm].)/;
			if (flags.some((f) => changing.test(f) && !(call.sub === "branch" && (f === "-a" || f === "--all")))) return false;
			// names are what is created, unless listing; --contains/--merged take a commit
			const takesValue = new Set(["--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"]);
			const values = call.rest.filter((_, i) => i > 0 && takesValue.has(call.rest[i - 1] as string));
			return listing || operands.every((o) => values.includes(o));
		}
		case "worktree":
		case "stash":
		case "notes":
			return operands[0] === "list" || (operands[0] === "show" && call.sub !== "worktree");
		case "remote":
			return operands.length === 0 || operands[0] === "show" || operands[0] === "get-url";
		default:
			return false;
	}
}

/** git subcommands whose path operands are overwritten or removed. */
const GIT_PATH_WRITERS = new Set(["checkout", "restore", "rm", "mv"]);
/** Options of those subcommands that take a value (not a path). */
const GIT_VALUE_OPTIONS = new Set(["-b", "-B", "--orphan", "-s", "--source", "--pathspec-from-file", "-m", "--conflict"]);

/** Path operands of git checkout/restore/rm/mv (after "--" when given, else every non-option operand). */
function gitPathTargets(call: GitCall): string[] {
	if (!GIT_PATH_WRITERS.has(call.sub)) return [];
	const dash = call.rest.indexOf("--");
	if (dash >= 0) return call.rest.slice(dash + 1);
	const out: string[] = [];
	for (let i = 0; i < call.rest.length; i++) {
		const a = call.rest[i] as string;
		if (GIT_VALUE_OPTIONS.has(a)) {
			i++;
			continue;
		}
		if (!a.startsWith("-")) out.push(a);
	}
	return out;
}

/** `git checkout origin/<base> -- <files>`: how a change to a protected file is taken back. */
function putsBack({ sub, rest }: GitCall, base: string): boolean {
	return sub === "checkout" && rest[0] === `origin/${base}` && rest[1] === "--";
}

function writeTargets(segment: string, cmd: { name: string; args: string[] } | null, line: CommandLine | null = null): string[] {
	const targets = shellWriteTargets(segment, cmd, line);
	if (cmd?.name === "git") {
		const call = gitCall(cmd.args);
		if (call !== null) targets.push(...gitPathTargets(call).map((t) => (call.dir !== null && !isAbsolute(t) ? join(call.dir, t) : t)));
	}
	return targets;
}

/** Device files that a redirection may always write, e.g. `2>/dev/null`. */
const HARMLESS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/tty"]);

function shellWriteTargets(segment: string, cmd: { name: string; args: string[] } | null, line: CommandLine | null = null): string[] {
	const targets: string[] = [];
	// With a parsed line, `segment` is masked: a `>` inside quotes or a heredoc body is not a redirection.
	for (const m of segment.matchAll(/(?:^|[^0-9&<>=-])\d?>>?\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|<>]+))/g)) {
		const raw = m[1] ?? m[2] ?? m[3];
		const t = raw !== undefined && line ? (line.quotedContent(raw) ?? line.restore(raw)) : raw;
		if (t !== undefined && !t.startsWith("&")) targets.push(t);
	}
	if (cmd !== null && ["tee", "rm", "mv", "cp", "truncate", "touch", "ln", "chmod", "sed"].includes(cmd.name)) {
		// not options, not redirections (`2>/dev/null` is a word to commandOf), not sed -i's empty suffix
		const operands = cmd.args.filter((a) => !a.startsWith("-") && a !== "" && !/^\d?>|^&>|^</.test(a));
		if (cmd.name === "cp" || cmd.name === "ln" || cmd.name === "mv") {
			const dest = operands.at(-1);
			const sources = operands.slice(0, -1);
			if (cmd.name === "mv") targets.push(...sources); // moved away = removed
			if (dest !== undefined) {
				// into a folder: what lands is folder/<name>; the folder itself is not replaced
				const intoDir = sources.length > 1 || dest.endsWith("/") || dest === "." || dest === "..";
				if (intoDir) targets.push(...sources.map((src) => join(dest, basename(src))));
				else targets.push(dest);
			}
		} else if (cmd.name === "sed") {
			// only in-place edits write
			if (cmd.args.some((a) => a === "-i" || a.startsWith("-i") || a === "--in-place")) targets.push(...operands.slice(1));
		} else {
			targets.push(...operands);
		}
	}
	return targets;
}

function guardBash(input: ToolCall, ctx: RunContext): Denial {
	const command = input.tool_input.command;
	if (typeof command !== "string") return "Bash needs a command string.";
	if (/(^|\s)--no-verify(\s|=|$)/.test(command)) {
		return "--no-verify is not allowed: the repo's hooks must run. Fix what they report instead.";
	}
	if (OPEN_LOGIN.test(command)) return LOGIN;
	const start = typeof input.cwd === "string" && isAbsolute(input.cwd) ? input.cwd : homeOf(ctx).path;
	// Variables the guard knows: the run's own, and what the command line assigns before it uses them.
	const vars = new Map<string, string>([
		[ENV_RUN_DIR, ctx.runDir],
		[ENV_SCRATCH, scratchOf(ctx)],
		...(ctx.box ? [["TMPDIR", ctx.box.tmp] as const] : []),
		["HOME", process.env.HOME ?? "/"],
		["PWD", start],
	]);
	return guardScript(command, ctx, start, vars, 0);
}

/** Most shells nested in shells (`bash -c`, `eval`, `sh <<EOF`) the guard follows. */
const MOST_NESTING = 3;

function guardScript(command: string, ctx: RunContext, start: string, vars: Map<string, string>, depth: number): Denial {
	if (depth > MOST_NESTING) return "This command nests shells too deeply for Flywheel's guard to check. Run the inner command directly.";
	const line = parseCommandLine(command);
	for (const script of line.shellScripts) {
		const inner = guardScript(script, ctx, start, new Map(vars), depth + 1);
		if (inner !== null) return inner;
	}
	// Every folder the command line may be in at this point; a target is checked against all of them.
	// A subshell ( ... ) or $( ... ) starts from its parent's folders and gives them back when it ends.
	// `cd` moves there when it surely succeeds (followed by `&&`, or into a folder that exists now);
	// otherwise the line may still be in the old folder too.
	let cwds = new Set<string>([start]);
	const outer: Set<string>[] = [];
	const seen = new Set<string>([start]);
	// Folders `mkdir` makes earlier on the line: a later `cd` into one succeeds as if it existed.
	const made = new Set<string>();
	const tokens = line.masked.split(/(\n|;|&&|\|\||\||&|\$\(|`|\(|\))/);
	let inBacktick = false;
	for (let i = 0; i < tokens.length; i++) {
		if (i % 2 === 1) {
			const d = tokens[i] as string;
			const opens = d === "(" || d === "$(" || (d === "`" && !inBacktick);
			const closes = d === ")" || (d === "`" && inBacktick);
			if (d === "`") inBacktick = !inBacktick;
			if (opens) outer.push(cwds);
			if (closes) cwds = outer.pop() ?? cwds;
			continue;
		}
		const masked = (tokens[i] as string).trim();
		if (masked === "") continue;
		const next = tokens[i + 1];
		const segment = line.restore(masked);
		if (noteAssignments(words(segment), vars)) {
			// `out=$(mktemp -d)/x`: the value is what a command prints, so nobody knows it here. It is not empty.
			const filled = next === "$(" || next === "`" ? /(\w+)=[^\s]*$/.exec(segment)?.[1] : undefined;
			if (filled !== undefined) vars.delete(filled);
			continue;
		}
		const cmd = commandOf(segment);
		// A script given to a shell is shell too.
		const script = cmd && SHELLS.has(cmd.name) && cmd.args.includes("-c") ? cmd.args[cmd.args.indexOf("-c") + 1] : cmd?.name === "eval" ? cmd.args.join(" ") : undefined;
		if (script !== undefined) {
			const inner = guardScript(script, ctx, start, new Map(vars), depth + 1);
			if (inner !== null) return inner;
		}
		if (cmd !== null && cmd.name === "popd") {
			cwds = new Set([...cwds, ...seen]);
			continue;
		}
		if (cmd !== null && (cmd.name === "cd" || cmd.name === "pushd")) {
			const found = cmd.args.find((a) => !a.startsWith("-"));
			const home = process.env.HOME ?? "/";
			const to = found === undefined ? (cmd.args.includes("-") ? null : home) : expandVars(found, vars).replace(/^~(?=$|\/)/, home);
			if (to === null || unresolved(to)) {
				cwds = new Set([...cwds, ...seen]); // `cd -` or a folder the guard cannot know: anywhere it has been
				continue;
			}
			const moved = new Set([...cwds].map((cwd) => resolve(cwd, to)));
			const sure = next === "&&" || [...moved].every((m) => isDir(m) || made.has(m));
			for (const m of moved) seen.add(m);
			cwds = sure ? moved : new Set([...cwds, ...moved]);
			continue;
		}
		if (cmd !== null && cmd.name === "mkdir" && cmd.args.some((a) => a === "-p" || /^-[a-z]*p/.test(a))) {
			for (const a of cmd.args.filter((x) => !x.startsWith("-"))) {
				const dir = expandVars(a, vars);
				if (unresolved(dir)) continue;
				for (const cwd of cwds) {
					// -p makes every parent too
					for (let d = resolve(cwd, dir); !made.has(d) && d !== dirname(d); d = dirname(d)) made.add(d);
				}
			}
		}
		const git = cmd?.name === "git" ? gitCall(cmd.args) : null;
		if (cmd !== null && showsLogin(cmd, git)) return LOGIN;
		if (git?.sub === "push") {
			return "Flywheel pushes for you. Commit your work and call the `finish` tool.";
		}
		if (cmd?.name === "gh") {
			return `Flywheel does the GitHub side: it comments, pushes and opens the PR.${ctx.issue ? ` The issue and its comments are in ${join(ctx.runDir, RUN.issue)}.` : " This story has no issue: the spec is all there is."} To ask the dev, use the \`ask\` tool.`;
		}
		if (cmd?.name === "glab") return "Flywheel does the GitLab side: it pushes and opens the MR. To ask the dev, use the `ask` tool.";
		// The reviewer may change its own clone in the run dir, nothing else.
		const ownClone = git !== null && [...cwds].every((cwd) => within(ctx.runDir, git.dir === null ? cwd : resolve(cwd, expandVars(git.dir, vars))));
		if (ctx.role === "reviewer" && git !== null && GIT_MUTATING.has(git.sub) && !ownClone && !onlyLists(git)) {
			return `The reviewer changes nothing: \`git ${git.sub}\` is not allowed. Review HEAD as it is and submit with the \`review\` tool.`;
		}
		for (const raw of writeTargets(masked, cmd, line)) {
			const t = expandVars(raw, vars);
			if (HARMLESS.has(t)) continue;
			if (ctx.role === "reviewer" && unresolved(t)) {
				return `Flywheel's guard cannot tell where \`${raw}\` points, so the reviewer may not write it. Write under the scratch folder by its full path or as \`$FLYWHEEL_SCRATCH/...\` (${scratchOf(ctx)}).`;
			}
			for (const cwd of cwds) {
				const abs = isAbsolute(t) ? resolve(t) : resolve(cwd, t);
				if (within(realish(ctx.runDir), realish(abs))) {
					const denied = changesRun(abs, ctx);
					if (denied !== null) return denied;
					continue;
				}
				// On Linux a command's /tmp is the run's own.
				if (inTmp(abs, ctx) || (ctx.box && process.platform === "linux" && within("/tmp", abs) && placeOf(abs, ctx) === null)) continue;
				if (ctx.role === "reviewer") return `The reviewer writes nothing outside the scratch folder (${abs}). Put scratch files in ${scratchOf(ctx)} and submit your review with the \`review\` tool.`;
				const place = placeOf(abs, ctx);
				if (place === null) continue;
				if ("denied" in place) return place.denied;
				if (git !== null && !/[<>]/.test(masked) && putsBack(git, ctx.repos.find((repo) => repo.name === place.name)?.base ?? "") && gitPathTargets(git).some((t) => raw === t || raw === join(git.dir ?? "", t))) continue;
				const held = protectedTree(abs, place.root);
				if (held !== null) return `${place.name}/${relative(place.root.worktree, abs) || "."} is or holds a protected path (${held}); ${PROTECTED_HINT}`;
			}
		}
	}
	return null;
}

const PATHS = ["file_path", "notebook_path", "path", "filePath"];

/** Claude Code's own tools run outside the sandbox, so they are held to what commands may read. */
function guardRead(call: ToolCall, ctx: RunContext): Denial {
	const named = PATHS.map((key) => call.tool_input[key]).filter((path) => typeof path === "string" && path !== "") as string[];
	if (named.some((path) => OPEN_LOGIN.test(path))) return LOGIN;
	if (!ctx.box) return null;
	const { box } = ctx;
	const start = call.cwd ?? homeOf(ctx).path;
	const from = resolve(start, typeof call.tool_input.path === "string" ? call.tool_input.path : ".");
	// Up to its first wildcard, a pattern is a path too.
	const globs = [call.tool_name === "Glob" ? call.tool_input.pattern : null, call.tool_input.glob].filter((glob) => typeof glob === "string") as string[];
	const wanted = [...named.map((path) => resolve(start, path)), ...globs.flatMap((glob) => (/^[~/]|\.\./.test(glob) ? [resolve(from, literalPrefix(glob) || "/")] : []))];
	const own = [...savedOutputs(ctx), taskOutputs(ctx)].map(realish);
	const refused = wanted.find((path) => !shows(box, path) && !own.some((root) => within(root, realish(path))));
	if (refused === undefined) return null;
	const inside = process.platform === "linux" && within("/tmp", refused) ? ` What your commands call /tmp is ${box.tmp} for this tool.` : "";
	return `${refused} is not among the files of this story, so it is not yours to read.${inside} If the work cannot be done without it, ${ctx.role === "builder" ? "use the `ask` tool" : "say what you could not check"}.`;
}

/**
 * The PreToolUse guard. For the tools of Claude Code itself it is the only limit. For commands it is a rule, and the
 * sandbox is the limit: here they hear what to do instead. Builders write in the story's writable repos, never a
 * protected path; reviewers write in the scratch folder only. Neither pushes, skips the repo's hooks, uses GitHub, or
 * has a login printed.
 */
export function guard(call: ToolCall, ctx: RunContext): Denial {
	if (WRITE_TOOLS.has(call.tool_name)) return guardWrite(call, ctx);
	// What another server does is up to the repo that set it up, and it runs in the sandbox.
	if (call.tool_name.startsWith("mcp__")) return null;
	if (["EnterWorktree", "ExitWorktree"].includes(call.tool_name) || call.tool_input.isolation === "worktree") return "Flywheel has made the clones that this story works in, and no others are made. Work in them.";
	if (call.tool_name === "Bash" || typeof call.tool_input.command === "string") return guardBash(call, ctx);
	return guardRead(call, ctx);
}

/** Shows that the run is alive. Never fails: the guard's answer matters more. */
function touch(env: Readonly<Record<string, string | undefined>>): void {
	const dir = env[ENV_RUN_DIR];
	if (!dir) return;
	try {
		writeFileSync(join(dir, RUN.activity), "");
	} catch {
		// Nothing to do about it here.
	}
}

const TELL_EVERY = 5 * 60_000;

/**
 * An agent has no sense of time: one stopped with 80 minutes left, sure that it had nine. So it is told, now and
 * then, with a tool's result. Subagents are not: the time is for the one who finishes. Never fails, as `touch`.
 */
export function clock(stdin: string, env: Readonly<Record<string, string | undefined>>, now: number): string {
	try {
		const ctx = readContext(env);
		if (!ctx || (JSON.parse(stdin) as { agent_id?: unknown }).agent_id) return "";
		const file = join(ctx.runDir, RUN.clock);
		const told = existsSync(file) ? Number(readFileSync(file, "utf8")) : ctx.startedAt;
		if (now - told < TELL_EVERY) return "";
		writeFileSync(file, String(now));
		const minutes = (ms: number): number => Math.max(0, Math.floor(ms / 60_000));
		const additionalContext = `Flywheel's clock: ${minutes(now - ctx.startedAt)} minutes used, ${minutes(ctx.deadline - now)} left.`;
		return JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext } });
	} catch {
		return "";
	}
}

/** `flywheel hook <event>`: what to print. A call or a run that cannot be read is denied. */
export function hook(event: string, stdin: string, env: Readonly<Record<string, string | undefined>>): string {
	touch(env);
	if (event === "post-tool-use") return clock(stdin, env, Date.now());
	if (event !== "pre-tool-use") return "";
	let denial: Denial;
	try {
		const call = JSON.parse(stdin) as ToolCall;
		const ctx = readContext(env);
		if (typeof call.tool_name !== "string" || typeof call.tool_input !== "object" || call.tool_input === null) denial = "Flywheel's guard could not read this tool call. Try it again.";
		else denial = ctx ? guard(call, ctx) : "Flywheel's guard could not read the run, so every tool is denied. Stop here.";
	} catch (error) {
		denial = `Flywheel's guard failed on this call, so it is denied: ${error instanceof Error ? error.message : String(error)}`;
	}
	if (denial === null) return "";
	return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: denial } });
}
