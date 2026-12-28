/**
 * The box that an agent's commands run in. Claude Code itself stays outside, so no command can read its login. In the
 * box nothing is there or writable unless it is named here, and what a command starts is in the box as well: a script,
 * a test, a git hook. The rules for macOS follow those of Limen (MIT, Adam Gospodarczyk):
 * see THIRD_PARTY_NOTICES.md. Why it is so is in record 16.
 */
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Exec } from "../exec.ts";
import { gitWith } from "../git/git.ts";
import { hostHome, type Within } from "../git/workspace.ts";
import { NAMED } from "../secrets.ts";
import { npmrcWithoutLogin } from "./credentials.ts";

export interface BoxRepo {
	readonly path: string;
	/** Whether its files may change. */
	readonly files: boolean;
	/** Whether commits may be made. Its git config and hooks never change. */
	readonly commits: boolean;
	/** In it, and not to be changed. */
	readonly locked: readonly string[];
}

/** Absolute paths, each with all that is in it. */
export interface Box {
	readonly repos: readonly BoxRepo[];
	readonly read: readonly string[];
	readonly write: readonly string[];
	/** The home folder a command sees. The dev's own is not there. */
	readonly home: string;
	/** For temporary files. On Linux a command knows it as /tmp. */
	readonly tmp: string;
	/** Variables that stay although their names say that they hold a key. */
	readonly variables: readonly string[];
}

const MAC = process.platform === "darwin";
const SEATBELT = "/usr/bin/sandbox-exec";

/** What git writes when somebody commits. Not here, and so locked: config, hooks, info, and what points git elsewhere. */
const GIT_FOLDERS = "objects|refs|logs|rebase-merge|rebase-apply|sequencer|lfs";
const GIT_FILES = "HEAD|ORIG_HEAD|FETCH_HEAD|MERGE_HEAD|MERGE_MSG|MERGE_MODE|MERGE_RR|AUTO_MERGE|CHERRY_PICK_HEAD|REVERT_HEAD|REBASE_HEAD|COMMIT_EDITMSG|SQUASH_MSG|TAG_EDITMSG|index|index\\.stash\\.[0-9]+|next-index-[0-9]+|packed-refs|shallow";
const GIT_LOCKED = ["config", "hooks", "info", "objects/info"];

export const isWithin = (dir: string, path: string): boolean => path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep);

/** Where a path leads in the end, also when its last part is not there yet. */
export function realish(path: string): string {
	let head = resolve(path);
	const rest: string[] = [];
	for (;;) {
		try {
			return join(realpathSync.native(head), ...rest);
		} catch {
			const parent = dirname(head);
			if (parent === head) return resolve(path);
			rest.unshift(basename(head));
			head = parent;
		}
	}
}

const untilde = (path: string, home: string): string => resolve(path.replace(/^~(?=$|\/)/, home));
const pathsIn = (entries: readonly string[], home: string): string[] => entries.filter((entry) => !entry.startsWith("$")).map((entry) => untilde(entry, home));

/** Where toolchains live in a home folder. The second list is also looked for there by name, so the box's home links to it. */
const TOOLCHAINS = [".bun/bin", ".deno/bin", ".fnm", ".goenv", ".local/bin", ".local/share/fnm", ".local/share/uv", ".local/share/pnpm", ".nodenv", ".proto", "Library/pnpm", "Library/Application Support/fnm", "Library/Java"];
const TOOLCHAINS_BY_NAME = [".asdf", ".cargo/bin", ".local/share/mise", ".nvm", ".pyenv", ".rbenv", ".rustup", ".sdkman", ".volta"];

/** The programs that the dev's PATH finds in their home folder. */
function toolsOf(path: string, home: string): string[] {
	const named = [...TOOLCHAINS, ...TOOLCHAINS_BY_NAME].map((folder) => join(home, folder));
	const onPath = path.split(delimiter).filter((entry) => isAbsolute(entry) && resolve(entry) !== resolve(home) && !isWithin(resolve(entry), resolve(home)));
	return [...new Set([...named, ...onPath, dirname(process.execPath)])].filter(existsSync);
}

/** Where Xcode keeps its tools, when it is what `/usr/bin/git`, `cc` and the like stand for on this Mac. The Command Line Tools are open to all as it is. */
export function xcodeTools(chosen = process.env.DEVELOPER_DIR): string | null {
	if (!MAC) return null;
	const dir = realish(chosen || "/var/db/xcode_select_link");
	return /\.app\/Contents\/Developer$/.test(dir) && existsSync(dir) ? dir : null;
}
/** Its tools load parts from all over the app, and do not start before they see that its license was accepted. */
const xcodeFiles = (tools: string | null): string[] => (tools === null ? [] : [dirname(tools), "/Library/Preferences/com.apple.dt.Xcode.plist"]);

/**
 * What is in /usr/bin only looks for the real tool. That takes seconds without its cache, which is in the dev's own
 * folder for temporary files and says which program the dev's `git` is, so no command may write it. Hence the real
 * ones go before it. A compiler that is called by itself has to be told where the headers are.
 */
function withXcode(tools: string, path: string, sdk = join(tools, "Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk")): Record<string, string> {
	const real = [join(tools, "usr/bin"), join(tools, "Toolchains/XcodeDefault.xctoolchain/usr/bin")];
	return { PATH: path.split(delimiter).flatMap((dir) => (dir === "/usr/bin" ? [...real, dir] : [dir])).join(delimiter), SDKROOT: sdk };
}

export interface BoxRequest {
	readonly repos: readonly BoxRepo[];
	readonly home: string;
	readonly tmp: string;
	readonly read?: readonly string[];
	readonly write?: readonly string[];
	/** From the machine config: what else the commands may read and write, `~` for the dev's home. */
	readonly mayRead?: readonly string[];
	readonly mayWrite?: readonly string[];
}

export function boxOf({ repos, home, tmp, read = [], write = [], mayRead = [], mayWrite = [] }: BoxRequest, theirs = homedir(), path = process.env.PATH ?? ""): Box {
	return { repos, home, tmp, variables: mayRead.filter((entry) => entry.startsWith("$")).map((entry) => entry.slice(1)), read: [...new Set([...toolsOf(path, theirs), ...xcodeFiles(xcodeTools()), ...read, ...pathsIn(mayRead, theirs)])], write: [...write, ...pathsIn(mayWrite, theirs)] };
}

/** Makes the folders of a box. What the dev shares from their home is found in the box's home under the same name. */
export function furnish(box: Box, theirs = homedir()): void {
	for (const dir of [box.home, box.tmp]) mkdirSync(dir, { recursive: true, mode: 0o700 });
	// Someone else could have made a folder of this name in a place that all may write.
	const tmp = lstatSync(box.tmp);
	if (!tmp.isDirectory() || (process.getuid !== undefined && tmp.uid !== process.getuid())) throw new Error(`${box.tmp} is not this user's folder`);
	const shared = [...TOOLCHAINS_BY_NAME.map((folder) => join(theirs, folder)), ...box.read, ...box.write].filter((path) => path !== theirs && isWithin(theirs, path) && existsSync(path));
	for (const path of shared) {
		const rel = relative(theirs, path);
		if (TOOLCHAINS.includes(rel) || isWithin(path, box.home)) continue;
		const link = join(box.home, rel);
		try {
			lstatSync(link);
		} catch {
			mkdirSync(dirname(link), { recursive: true });
			symlinkSync(path, link);
		}
	}
	const npmrc = join(box.home, ".npmrc");
	if (!existsSync(npmrc)) writeFileSync(npmrc, npmrcWithoutLogin(theirs));
}

/** Of a run: outside its folder on macOS, where the path of a socket may hold only a hundred characters. */
export const tmpOf = (scratch: string): string => (MAC ? join("/private/tmp", `flywheel-${createHash("sha256").update(scratch).digest("hex").slice(0, 12)}`) : join(scratch, "tmp"));
/** Claude Code's own temporary files. Commands may read what it saved of their output there, and nothing else. */
export const claudeTmpOf = (scratch: string): string => join(realish("/tmp"), `flywheel-cc-${createHash("sha256").update(scratch).digest("hex").slice(0, 12)}`);
export const dropTmp = (scratch: string): void => {
	for (const dir of [claudeTmpOf(scratch), ...(MAC ? [tmpOf(scratch)] : [])]) rmSync(dir, { recursive: true, force: true });
};

/** Variables that would lead a tool to the dev's folders, or that let whoever holds them act as the dev. */
const DROPPED = /^(ANTHROPIC_.*|CLAUDE.*|FLYWHEEL_BIN|SSH_AUTH_SOCK|SSH_AGENT_PID|GPG_AGENT_INFO|XDG_.*|CARGO_HOME|GOPATH|GOCACHE|GOMODCACHE|PNPM_HOME|NPM_CONFIG_.*|npm_config_.*|YARN_CACHE_FOLDER|PIP_CACHE_DIR|BASH_ENV|ENV|GIT_CONFIG.*|GIT_ASKPASS|SSH_ASKPASS|DBUS_SESSION_BUS_ADDRESS)$/;

/** The environment of a command in the box: no login, and nobody's home but the box's. */
export function commandEnv(box: Box, from: Readonly<Record<string, string | undefined>>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(from)) if (value !== undefined && (box.variables.includes(name) || (!NAMED.test(name) && !DROPPED.test(name)))) env[name] = value;
	const tmp = MAC ? box.tmp : "/tmp";
	const xcode = xcodeTools(from.DEVELOPER_DIR);
	return {
		...env,
		...(xcode && env.PATH ? withXcode(xcode, env.PATH, env.SDKROOT) : {}),
		HOME: box.home,
		TMPDIR: tmp,
		TMP: tmp,
		TEMP: tmp,
		SHELL,
		GIT_TERMINAL_PROMPT: "0",
		// The cache in ~/.bun may be a link to the dev's.
		BUN_INSTALL_CACHE_DIR: join(box.home, ".cache/bun"),
		// Go makes its folders read-only, and then nobody can remove them.
		GOFLAGS: [from.GOFLAGS, "-modcacherw"].filter(Boolean).join(" "),
	};
}

/** The dev's own may be another, whose settings are not in the box. */
export const SHELL = existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";

const paths = (kind: "subpath" | "literal", list: readonly string[]): string => [...new Set(list.map(realish))].map((path) => `(${kind} ${JSON.stringify(path)})`).join(" ");
const rule = (what: string, list: string): string => (list === "" ? "" : `(${what} ${list})\n`);
const pattern = (path: string): string => realish(path).replace(/[.+*?^${}()|[\]\\]/g, "\\$&");

/**
 * pnpm 12 locks its store in folders of these names, wherever TMPDIR points, and does not start without them. They are
 * the dev's pnpm's as well. So only plain files may be made there: a link would send the dev's pnpm elsewhere, and it
 * fails on a folder. None may go, as a lock that is held would then be free for another.
 */
function pnpmLocks(): string {
	const folder = `^/private/tmp/pnpm-[a-z-]+-locks-${process.getuid?.() ?? 0}`;
	const [folders, locks] = [`(regex #"${folder}$")`, `(regex #"${folder}/[^/]+\\.lock$")`];
	return `(allow file-read-data ${folders} ${locks})
(allow file-write-create (require-all ${folders} (vnode-type DIRECTORY)) (require-all ${locks} (vnode-type REGULAR-FILE)))
(allow file-write-mode ${folders} ${locks})
(allow file-write-data ${locks})
`;
}

const above = (path: string): string[] => (dirname(path) === path ? [path] : [path, ...above(dirname(path))]);

/** For macOS. Later rules win. */
export function seatbelt(box: Box, file: string | null = null): string {
	const files = box.repos.filter((repo) => repo.files).map((repo) => repo.path);
	const git = box.repos.map((repo) => join(repo.path, ".git"));
	const write = [...box.write, box.home, box.tmp];
	return `(version 1)
(allow default)
(deny file-write* (subpath "/"))
(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))
(deny file-read-data (subpath "/"))
(allow file-read-data (literal "/") (subpath "/System") (subpath "/usr") (subpath "/bin") (subpath "/sbin") (subpath "/dev") (subpath "/private/etc") (subpath "/private/var/db/timezone") (subpath "/private/var/select") (subpath "/Library/Developer") (subpath "/Library/Frameworks") (subpath "/Library/Java") (subpath "/Library/Apple") (subpath "/opt/homebrew") (subpath "/nix"))
(deny file-read-data (subpath "/usr/local/var") (subpath "/opt/homebrew/var"))
${rule("allow file-read-data", paths("subpath", [...box.read, ...write, ...box.repos.map((repo) => repo.path)]))}${rule("allow file-read-data", paths("literal", box.repos.flatMap((repo) => above(dirname(realish(repo.path))))))}${rule("allow file-write*", paths("subpath", [...write, ...files]))}${rule("deny file-write*", paths("subpath", [...git, ...box.repos.flatMap((repo) => repo.locked.map((path) => join(repo.path, path)))]))}${box.repos
		.filter((repo) => repo.commits)
		.map((repo) => `(allow file-write* (regex #"^${pattern(repo.path)}/\\.git/(${GIT_FOLDERS})(/|$)") (regex #"^${pattern(repo.path)}/\\.git/(${GIT_FILES})(\\.lock|\\.new)?$"))\n(deny file-write* (subpath ${JSON.stringify(join(realish(repo.path), ".git/objects/info"))}))\n`)
		.join("")}${pnpmLocks()}${file === null ? "" : rule("allow file-write* file-read-data", paths("literal", [file]))}(deny mach-lookup)
(allow mach-lookup (global-name "com.apple.bsd.dirhelper") (global-name "com.apple.diagnosticd") (global-name "com.apple.logd") (global-name "com.apple.logd.events") (global-name "com.apple.system.logger") (global-name "com.apple.system.DirectoryService.libinfo_v1") (global-name "com.apple.system.notification_center") (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.opendirectoryd.membership") (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent") (global-name "com.apple.dnssd.service") (global-name "com.apple.SystemConfiguration.configd") (global-name "com.apple.SystemConfiguration.DNSConfiguration"))
; Dev servers and test runners that watch files do not start without it. It tells the names of files that change, also of the dev's.
(allow mach-lookup (global-name "com.apple.FSEvents"))
; A browser finds its own parts by these.
(allow mach-lookup (global-name-regex #"^(org\\.chromium|com\\.google\\.chrome)\\."))
(deny signal)
(allow signal (target same-sandbox))
(deny process-info*)
(allow process-info* (target same-sandbox))
(deny network-outbound (subpath "/"))
(allow network-outbound (literal "/private/var/run/mDNSResponder") (literal "/private/var/run/syslog"))
${rule("allow network-outbound", paths("subpath", [...write, ...files]))}`;
}

const SYSTEM = ["/usr", "/etc", "/opt", "/snap", "/nix"];
const ROOT_FOLDERS = ["/bin", "/sbin", "/lib", "/lib32", "/lib64", "/libx32"];
const bind = (how: string, list: readonly string[]): string[] => list.flatMap((path) => [how, path, path]);

/** For Linux. Each mount hides what was at its place before, so what is locked comes after what holds it. */
export function bubblewrap(box: Box, cwd: string, file: string | null = null): string[] {
	const roots = ROOT_FOLDERS.filter(existsSync);
	const isLink = (path: string): boolean => lstatSync(path).isSymbolicLink();
	const names = existsSync("/etc/resolv.conf") ? realpathSync("/etc/resolv.conf") : null;
	return [
		...["--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try", "--die-with-parent", "--new-session"],
		...bind("--ro-bind-try", [...SYSTEM, ...roots.filter((path) => !isLink(path))]),
		...roots.filter(isLink).flatMap((path) => ["--symlink", readlinkSync(path), path]),
		...(names && !SYSTEM.some((root) => isWithin(root, names)) ? bind("--ro-bind", [names]) : []),
		...["--proc", "/proc", "--dev", "/dev", "--bind", box.tmp, "/tmp"],
		// Not twice: there is no making a place for a folder inside one that is there already.
		...bind("--ro-bind-try", box.read.filter((path) => ![...SYSTEM, ...box.read.filter((other) => other !== path)].some((root) => isWithin(root, path)))),
		...bind("--bind-try", box.write),
		...bind("--bind", [box.home]),
		...box.repos.flatMap(({ path, files, commits, locked }) => {
			const git = join(path, ".git");
			return [
				...bind(files ? "--bind-try" : "--ro-bind-try", [path]),
				...bind(commits ? "--bind-try" : "--ro-bind-try", [git]),
				...bind("--ro-bind-try", [...GIT_LOCKED.map((name) => join(git, name)), ...locked.map((name) => join(path, name))]),
			];
		}),
		...(file === null ? [] : bind("--bind", [file])),
		...["--remount-ro", "/", "--chdir", cwd],
	];
}

const bwrap = (): string | null => ["/usr/bin/bwrap", "/usr/local/bin/bwrap", "/run/current-system/sw/bin/bwrap"].find(existsSync) ?? null;

let trouble: string | null | undefined;
/** Why commands cannot be boxed on this machine, or null. It is tried out once: a container may forbid it. */
export function boxTrouble(): string | null {
	if (trouble !== undefined) return trouble;
	const program = MAC ? (existsSync(SEATBELT) ? SEATBELT : null) : process.platform === "linux" ? bwrap() : null;
	if (program === null) return (trouble = process.platform === "linux" ? "bubblewrap is not installed (`apt install bubblewrap`)" : `there is no sandbox for ${process.platform}`);
	const { exitCode, stderr } = Bun.spawnSync(MAC ? [program, "-p", "(version 1)(allow default)", "/usr/bin/true"] : [program, "--unshare-user", "--unshare-pid", "--ro-bind", "/", "/", "--proc", "/proc", "/usr/bin/env", "true"]);
	return (trouble = exitCode === 0 ? null : `${basename(program)} does not work here: ${stderr.toString().trim() || `exit ${exitCode}`}`);
}

/** The command line that runs `argv` in the box. */
export function boxed(box: Box, argv: readonly string[], cwd: string, file: string | null = null): [string, ...string[]] {
	const wrong = boxTrouble();
	if (wrong !== null) throw new Error(`commands cannot be kept in a sandbox: ${wrong}`);
	return MAC ? [SEATBELT, "-p", seatbelt(box, file), ...argv] : [bwrap() as string, ...bubblewrap(box, cwd, file), "--", ...argv];
}

const roots = (box: Box): string[] => [...box.read, ...box.write, box.home, box.tmp, ...box.repos.map((repo) => repo.path)];
/** What every command can read: the system, with no files of the dev's. */
const OPEN = MAC ? ["/System", "/usr", "/bin", "/sbin", "/dev", "/private/etc", "/Library/Developer", "/Library/Frameworks", "/opt/homebrew", "/nix"] : [...SYSTEM, ...ROOT_FOLDERS, "/dev"];
/** Whether a path is in the box, seen through links. */
export const shows = (box: Box, path: string): boolean => [...OPEN, ...roots(box)].some((root) => isWithin(realish(root), realish(path)));

/** Runs commands in the box, for code that works on what an agent has made. */
export const execIn = (exec: Exec, box: Box): Exec => async (request) => {
	furnish(box);
	const cwd = request.cwd ?? box.home;
	return exec({ ...request, cwd, argv: boxed(box, request.argv, cwd), env: commandEnv(box, request.env ?? process.env) });
};

/** Git and commands for code that works in a story's clones. All of the clones may change, as no agent runs in this one. */
export const withinBox = (exec: Exec, base: Pick<Box, "read" | "write" | "variables"> | null, bin?: string): Within => (ws, reads = []) => {
	if (base === null) return { git: gitWith(exec, bin), exec };
	const { read, write, variables } = base;
	const inside = execIn(exec, { variables, write, read: [...read, ...reads], ...hostHome(ws), repos: ws.sites.map(({ name }) => ({ path: join(ws.dir, name), files: true, commits: true, locked: [] })) });
	return { git: gitWith(inside, bin), exec: inside };
};

/** Puts the repo's own hooks where nobody can change them. */
export const copyHooks = (from: string, to: string): void => {
	mkdirSync(to, { recursive: true });
	for (const name of existsSync(from) ? readdirSync(from) : []) if (!name.endsWith(".sample")) cpSync(join(from, name), join(to, name), { recursive: true });
};
