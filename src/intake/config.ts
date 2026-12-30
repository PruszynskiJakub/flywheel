import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { Git } from "../git/git.ts";
import type { Limits, Role } from "../kernel/fact.ts";
import { BUSY_PERCENT } from "../kernel/tick.ts";
import type { Executor } from "../run/claude.ts";
import { findSkills } from "../run/skills.ts";
import { type Checked, parseYaml, Shape } from "./shape.ts";

const SLUG = /^[\w.-]+\/[\w.-]+$/;
/** On GitLab groups may hold groups. */
const GITLAB_SLUG = /^[\w.-]+(\/[\w.-]+)+$/;

export interface Home {
	/** `owner/name` */
	readonly slug: string;
	/** The dev's own clone. Its checkout is never touched. */
	readonly path: string;
}

/** `~/.flywheel/config.yaml`: what this machine can run, and the repos it serves. */
export interface MachineConfig {
	readonly cap: number;
	readonly pollSeconds: number;
	readonly retentionDays: number;
	/** Run by `sh` when a story starts to wait for the dev. Null: nobody is told. */
	readonly notify: string | null;
	/** Below this much free disk no new story is started. */
	readonly minFreePercent: number;
	/** Above this much of the processor in use, no agent is started. 100: never held back. */
	readonly busyPercent: number;
	readonly executors: Readonly<Record<string, Executor>>;
	/** Credentials that agents may read after all. */
	readonly mayRead: readonly string[];
	/** Folders outside the story that agents' commands may write. */
	readonly mayWrite: readonly string[];
	/** `none`: agents' commands run with all that the dev may do. */
	readonly sandbox: "commands" | "none";
	/** What agents choose from. In a parsed file folders that may hold several; in a loaded one each is a skill. */
	readonly skills: readonly string[];
	readonly repos: readonly Home[];
	readonly bins: { readonly claude: string; readonly pi: string; readonly gh: string; readonly glab: string; readonly git: string };
}

export const machineFile = (home: string): string => join(home, "config.yaml");

export function parseMachine(text: string): Checked<MachineConfig> {
	const yaml = parseYaml(text);
	if ("problems" in yaml) return yaml;
	const s = new Shape();
	const raw = s.map(yaml.ok, "the config", ["cap", "pollSeconds", "retentionDays", "notify", "minFreePercent", "busyPercent", "personal", "mayRead", "mayWrite", "sandbox", "skills", "executors", "repos", "bins"], ["runner", "herdr", "briefingMaxBytes"]);
	const bins = s.map(raw.bins, "bins", ["claude", "pi", "gh", "glab", "git"]);
	const harnesses = { claude: s.text(bins.claude, "bins.claude", "claude"), pi: s.text(bins.pi, "bins.pi", "pi") };
	const personal = s.flag(raw.personal, "personal", false);
	const mayRead = s.texts(raw.mayRead, "mayRead");
	for (const entry of mayRead) if (!/^([~/]|\$\w+$)/.test(entry)) s.problems.push(`mayRead: ${entry} must be a path that starts with ~ or /, or a variable such as $NAME`);
	const mayWrite = s.texts(raw.mayWrite, "mayWrite");
	for (const entry of mayWrite) if (!/^[~/]./.test(entry)) s.problems.push(`mayWrite: ${entry} must be a path that starts with ~/ or /`);
	const sandbox = s.oneOf(raw.sandbox, "sandbox", ["commands", "none"], "commands");
	const skills = s.texts(raw.skills, "skills").map((path) => resolve("/", path.replace(/^~(?=$|\/)/, homedir())));
	const executors: Record<string, Executor> = {};
	for (const [name, value] of Object.entries(s.map(raw.executors, "executors", null))) {
		const at = `executors.${name}`;
		const fields = s.map(value, at, ["harness", "model", "thinking"]);
		const harness = s.oneOf(fields.harness, `${at}.harness`, ["claude", "pi"], "claude");
		const model = s.text(fields.model, `${at}.model`);
		const thinking = s.oneOf(fields.thinking, `${at}.thinking`, ["off", "low", "medium", "high", "xhigh", "max"], "medium");
		executors[name] = { harness, model, effort: harness === "claude" && thinking === "off" ? "low" : thinking, bin: harnesses[harness], personal, mayRead, mayWrite, sandbox };
	}
	const list = Array.isArray(raw.repos) ? (raw.repos as unknown[]) : [];
	if (raw.repos && !Array.isArray(raw.repos)) s.problems.push("repos must be a list");
	const repos = list.map((entry, i): Home => {
		const fields = s.map(entry, `repos[${i}]`, ["slug", "path"]);
		const slug = s.text(fields.slug, `repos[${i}].slug`);
		const path = s.text(fields.path, `repos[${i}].path`);
		if (slug && !SLUG.test(slug)) s.problems.push(`repos[${i}].slug must look like owner/name`);
		if (path && !isAbsolute(path)) s.problems.push(`repos[${i}].path must be absolute`);
		return { slug, path };
	});
	if (new Set(repos.map((repo) => repo.slug)).size < repos.length) s.problems.push("repos lists a repo twice");
	return s.done({
		cap: s.count(raw.cap, "cap", 6),
		pollSeconds: s.count(raw.pollSeconds, "pollSeconds", 30),
		retentionDays: s.count(raw.retentionDays, "retentionDays", 30),
		minFreePercent: s.count(raw.minFreePercent, "minFreePercent", 5, 0),
		busyPercent: s.count(raw.busyPercent, "busyPercent", BUSY_PERCENT),
		notify: raw.notify === undefined || raw.notify === null ? null : s.text(raw.notify, "notify"),
		executors,
		mayRead,
		mayWrite,
		sandbox,
		skills,
		repos,
		bins: { ...harnesses, gh: s.text(bins.gh, "bins.gh", "gh"), glab: s.text(bins.glab, "bins.glab", "glab"), git: s.text(bins.git, "bins.git", "git") },
	});
}

export function loadMachine(home: string): Checked<MachineConfig> {
	const path = machineFile(home);
	if (!existsSync(path)) return { problems: [`there is no ${path}. Run \`flywheel init\` in your clone of a repo to make it, or write it yourself:\n\n${MACHINE_EXAMPLE}`] };
	const parsed = parseMachine(readFileSync(path, "utf8"));
	const at = (problems: readonly string[]): Checked<MachineConfig> => ({ problems: problems.map((problem) => `${path}: ${problem}`) });
	if ("problems" in parsed) return at(parsed.problems);
	const { skills, problems } = findSkills(parsed.ok.skills);
	return problems.length > 0 ? at(problems) : { ok: { ...parsed.ok, skills } };
}

const MACHINE_EXAMPLE = `executors:
  strong: { harness: claude, model: opus, thinking: high }
  fast: { harness: claude, model: sonnet, thinking: medium }
repos:
  - { slug: acme/app, path: /Users/me/code/app }`;

export const REPO_FILE = ".agents/flywheel.yaml";

/** `.agents/flywheel.yaml` on the base branch: how Flywheel works in this repo. */
export interface RepoConfig {
	readonly label: string;
	readonly base: string;
	/** Executor names, the preferred first. */
	readonly roles: Readonly<Record<Role, readonly string[]>>;
	readonly checks: readonly string[];
	readonly limits: Limits;
	readonly runMinutes: number;
	readonly stallMinutes: number;
	readonly ports: { readonly base: number; readonly step: number };
	readonly protected: readonly string[];
	/** More rule files, as paths in the repo. The usual ones are found by themselves. */
	readonly rules: readonly string[];
	/** Whether a PR waits for CI. Without a word on it: yes, unless there are members. */
	readonly ci: boolean;
	/** A public repo is served only when it says so: agents read what strangers write there. */
	readonly public: boolean;
	/** The other repos that a story of this home may change or read. */
	readonly members: readonly Member[];
}

export interface Member {
	/** What specs call it, and its folder in a story. */
	readonly name: string;
	/** `owner/name`; on GitLab there may be groups in between. */
	readonly slug: string;
	/** The GitLab it is on, as `glab` knows it. Null: GitHub. */
	readonly gitlab: string | null;
	/** Where to clone it from. Null in a parsed file that does not say; a loaded config always has it. */
	readonly origin: string | null;
	readonly base: string;
	/** Only ever read. */
	readonly reference: boolean;
	readonly checks: readonly string[];
	readonly ci: boolean;
}

/** The home's folder in a story, and its name among the story's repos. */
export const HOME = "home";

function membersOf(s: Shape, raw: unknown): Member[] {
	if (raw && !Array.isArray(raw)) s.problems.push("members must be a list");
	const members = (Array.isArray(raw) ? (raw as unknown[]) : []).map((entry, i): Member => {
		const at = `members[${i}]`;
		const fields = s.map(entry, at, ["name", "repo", "gitlab", "remote", "base", "reference", "checks", "ci"], ["web"]);
		const name = s.text(fields.name, `${at}.name`);
		const slug = s.text(fields.repo, `${at}.repo`);
		// It is a folder next to the home's, and stands in file names and in specs.
		if (name && (!/^[a-z0-9][a-z0-9_-]*$/.test(name) || name === HOME)) s.problems.push(`${at}.name must be lower case letters, digits, - and _, and not "${HOME}"`);
		const gitlab = fields.gitlab === undefined ? null : s.text(fields.gitlab, `${at}.gitlab`);
		if (gitlab && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(gitlab)) s.problems.push(`${at}.gitlab must be a host name, such as gitlab.com`);
		if (slug && !(gitlab === null ? SLUG : GITLAB_SLUG).test(slug)) s.problems.push(`${at}.repo must look like ${gitlab === null ? "owner/name" : "group/name"}`);
		return {
			name,
			slug,
			gitlab,
			origin: fields.remote === undefined ? (gitlab === null ? null : `git@${gitlab}:${slug}.git`) : s.text(fields.remote, `${at}.remote`),
			base: s.text(fields.base, `${at}.base`, "main"),
			reference: s.flag(fields.reference, `${at}.reference`, false),
			checks: s.texts(fields.checks, `${at}.checks`),
			ci: s.flag(fields.ci, `${at}.ci`, true),
		};
	});
	const twice = (key: (member: Member) => string): boolean => new Set(members.map((member) => key(member).toLowerCase())).size < members.length;
	if (twice((member) => member.name)) s.problems.push("members has the same name twice");
	if (twice(({ gitlab, slug }) => `${gitlab ?? ""} ${slug}`)) s.problems.push("members has the same repo twice");
	return members;
}

/** A member on GitHub is taken to live where the home lives: the same host, reached the same way. */
export function originFor(homeOrigin: string, home: string, member: string): string | null {
	const at = homeOrigin.toLowerCase().lastIndexOf(home.toLowerCase());
	const [before, after] = [homeOrigin.slice(0, at), homeOrigin.slice(at + home.length)];
	return at > 0 && /[/:]$/.test(before) && /^(\.git)?\/?$/.test(after) ? `${before}${member}${after}` : null;
}

export function parseRepo(text: string): Checked<RepoConfig> {
	const yaml = parseYaml(text);
	if ("problems" in yaml) return yaml;
	const s = new Shape();
	const raw = s.map(yaml.ok, "the config", ["label", "base", "roles", "checks", "limits", "ports", "protected", "rules", "ci", "public", "members"], ["web"]);
	const roles = s.map(raw.roles, "roles", ["builder", "reviewer"]);
	const chain = (role: Role): readonly string[] => {
		const names = typeof roles[role] === "string" ? [roles[role]] : s.texts(roles[role], `roles.${role}`);
		if (names.length === 0) s.problems.push(`roles.${role} must name an executor of the machine config, or a list of them`);
		return names;
	};
	const limits = s.map(raw.limits, "limits", ["runMinutes", "stallMinutes", "retries", "continues", "reviewRounds", "sameFindingRounds", "ciMinutes", "silentMinutes"]);
	const limit = (name: string, fallback: number, least = 1): number => s.count(limits[name], `limits.${name}`, fallback, least);
	const ports = s.map(raw.ports, "ports", ["base", "step"]);
	const members = membersOf(s, raw.members);
	return s.done({
		label: s.text(raw.label, "label", "flywheel"),
		base: s.text(raw.base, "base", "main"),
		roles: { builder: chain("builder"), reviewer: chain("reviewer") },
		checks: s.texts(raw.checks, "checks"),
		limits: {
			retries: limit("retries", 2, 0),
			continues: limit("continues", 3, 0),
			reviewRounds: limit("reviewRounds", 5),
			sameFindingRounds: limit("sameFindingRounds", 3),
			ciMinutes: limit("ciMinutes", 60),
			silentMinutes: limit("silentMinutes", 10),
		},
		runMinutes: limit("runMinutes", 60),
		stallMinutes: limit("stallMinutes", 20),
		ports: { base: s.count(ports.base, "ports.base", 3000), step: s.count(ports.step, "ports.step", 10) },
		protected: s.texts(raw.protected, "protected"),
		rules: s.texts(raw.rules, "rules"),
		// A home with members holds specs and proof, and has as a rule no CI to wait for.
		ci: s.flag(raw.ci, "ci", members.length === 0),
		public: s.flag(raw.public, "public", false),
		members,
	});
}

/** A repo that nobody has set up, or whose setup is not merged yet. A file that is there and wrong is only `problems`. */
export interface NotSetUp {
	readonly problems: readonly string[];
	readonly absent: true;
}

/** What the clone knows as the default branch. */
const DEFAULT = "origin/HEAD";

/**
 * The config as committed, never the dev's own copy. Read from the last fetch, so it is there without a network.
 * `refs`: where to look for it, for whoever knows the default branch.
 */
export async function loadRepo(git: Git, { slug, path }: Home, refs: readonly string[] = [DEFAULT, "origin/main", "origin/master"]): Promise<Checked<RepoConfig> | NotSetUp> {
	/** Null when the branch or the file is not there. */
	const read = async (ref: string): Promise<string | null> => {
		try {
			return await git(path, "show", `${ref}:${REPO_FILE}`);
		} catch (error) {
			if (/invalid object name|does not exist in|exists on disk, but not in/.test(String(error))) return null;
			throw error;
		}
	};
	const parse = (text: string, ref: string): Checked<RepoConfig> => {
		const parsed = parseRepo(text);
		return "ok" in parsed ? parsed : { problems: parsed.problems.map((problem) => `${slug}, ${REPO_FILE} on ${ref}: ${problem}`) };
	};
	for (const ref of refs) {
		const text = await read(ref);
		if (text === null) {
			// The default branch has the say. The others are guesses, for a clone that does not know which one it is.
			if (ref === DEFAULT && (await git.ask(path, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`))) break;
			continue;
		}
		const first = parse(text, ref);
		if ("problems" in first) return first;
		const base = `origin/${first.ok.base}`;
		const own = base === ref ? text : await read(base);
		if (own === null) return { problems: [`${slug}: ${REPO_FILE} names the base ${first.ok.base}, and ${base} has no ${REPO_FILE}`] };
		const config = parse(own, base);
		if ("problems" in config || config.ok.members.length === 0) return config;
		// As it is written down, before any `insteadOf`, which will be applied to the member's as well.
		const homeOrigin = await git(path, "config", "--get", "remote.origin.url");
		const members = config.ok.members.map((member) => ({ ...member, origin: member.origin ?? originFor(homeOrigin, slug, member.slug) }));
		const problems = members.flatMap(({ name, origin, slug: own, gitlab }) => [
			...(origin === null ? [`${slug}: the member ${name} needs a \`remote\`, because ${homeOrigin} does not say where ${own} is`] : []),
			...(gitlab === null && own.toLowerCase() === slug.toLowerCase() ? [`${slug}: the member ${name} is the home itself`] : []),
		]);
		return problems.length > 0 ? { problems } : { ok: { ...config.ok, members } };
	}
	return { absent: true, problems: [`${slug} has no ${REPO_FILE} on its default branch. Run \`flywheel init\` in your clone to set it up, or write it yourself. The least it needs:\n\nroles: { builder: [strong], reviewer: [fast] }\nchecks: ["bun test"]`] };
}

/** The first executor of each chain that this machine has. The reviewer is another one than the builder when it can be. */
export function rolesOf(repo: Pick<RepoConfig, "roles">, machine: Pick<MachineConfig, "executors">): Checked<Readonly<Record<Role, Executor>>> {
	const usable = (role: Role): string[] => repo.roles[role].filter((name) => machine.executors[name]);
	const [builder] = usable("builder");
	const reviewers = usable("reviewer");
	const reviewer = reviewers.find((name) => name !== builder) ?? reviewers[0];
	const [b, r] = [builder && machine.executors[builder], reviewer && machine.executors[reviewer]];
	if (b && r) return { ok: { builder: b, reviewer: r } };
	const none = (role: Role): string => `none of the executors for the ${role} (${repo.roles[role].join(", ")}) can be used on this machine`;
	return { problems: [...(b ? [] : [none("builder")]), ...(r ? [] : [none("reviewer")])] };
}
