/**
 * What of the dev's credentials an agent cannot read. macOS holds the agent to it, and everything it starts, however
 * they try: a command, a script or a link. The guard only sees what a command says. See record 13.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { NAMED } from "../secrets.ts";

/** pi itself has to read it, so then only the guard keeps it from the agent. */
export const PI_LOGIN = ".pi/agent/auth.json";

/** In the home folder. `gh`'s own file is not here, because agents read the issue with `gh`: the guard keeps them out of it. */
const FILES = [
	".npmrc",
	".netrc",
	".git-credentials",
	".pypirc",
	".ssh",
	".gnupg",
	".aws",
	".azure",
	".kube",
	".config/gcloud",
	".config/glab-cli",
	"Library/Application Support/glab-cli",
	".config/op",
	".m2/settings.xml",
	".gradle/gradle.properties",
	".cargo/credentials.toml",
	".gem/credentials",
	".terraform.d/credentials.tfrc.json",
	".codex/auth.json",
	PI_LOGIN,
];

/** Hidden only when they hold a key: a shell can do without them, as the agent has the watch's PATH. */
const PROFILES = [".zshrc", ".zshenv", ".zprofile", ".zlogin", ".profile", ".bashrc", ".bash_profile", ".config/fish/config.fish"];

const holdsKey = (path: string): boolean => {
	try {
		return [...readFileSync(path, "utf8").matchAll(/^\s*(?:export\s+|set\s+-\S+\s+)?(\w+)(?:=|\s+)["']?[^\s"'$]/gm)].some(([, name = ""]) => NAMED.test(name));
	} catch {
		return false;
	}
};

const real = (path: string): string => {
	try {
		return realpathSync.native(path);
	} catch {
		return path;
	}
};

/** `mayRead` holds paths, each with all that is in it, and `$NAME` for a variable. */
export function hiddenFiles(mayRead: readonly string[] = [], home = homedir()): string[] {
	const allowed = mayRead.filter((entry) => !entry.startsWith("$")).map((path) => resolve(path.replace(/^~(?=$|\/)/, home)));
	const paths = [...FILES.map((file) => join(home, file)), ...PROFILES.map((file) => join(home, file)).filter(holdsKey)].filter((path) => !allowed.some((free) => path === free || path.startsWith(free.endsWith(sep) ? free : free + sep)));
	// Where a link leads as well: macOS judges the file that is opened in the end.
	return [...new Set(paths.flatMap((path) => [path, real(path)]))];
}

/** What Claude Code itself may be signed in with. */
const HARNESS = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN)|CLAUDE_CODE_OAUTH_TOKEN)$/;
export const isHiddenVariable = (name: string, mayRead: readonly string[] = []): boolean => NAMED.test(name) && !HARNESS.test(name) && !mayRead.includes(`$${name}`);

/** For `sandbox-exec`. Not to be written either: a file that is moved could be read at its new place. */
export const sandboxProfile = (hidden: readonly string[]): string => `(version 1)
(allow default)
(deny file-read-data file-write*
${hidden.map((path) => `\t(subpath ${JSON.stringify(path)})`).join("\n")})
; It runs as root, which a sandbox forbids by itself.
(allow process-exec (with no-sandbox) (literal "/bin/ps"))
`;

const SANDBOX = "/usr/bin/sandbox-exec";
export const canHide = (): boolean => process.platform === "darwin" && existsSync(SANDBOX);
export const confined = (argv: readonly string[], profile: string): string[] => [SANDBOX, "-f", profile, ...argv];

/** The dev's `.npmrc` without a login: where packages come from, and nothing else. npm, pnpm and yarn read it instead. */
export function npmrcWithoutLogin(home = homedir()): string {
	const path = join(home, ".npmrc");
	const lines = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];
	return lines.filter((line) => /^\s*((@[\w.-]+:)?registry|cafile|strict-ssl)\s*=/.test(line) && !line.includes("@", line.indexOf("="))).map((line) => `${line.trim()}\n`).join("");
}
