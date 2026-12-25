import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { Git } from "../git/git.ts";
import type { Limits, Role } from "../kernel/fact.ts";
import type { Executor } from "../run/claude.ts";
import { type Checked, parseYaml, Shape } from "./shape.ts";

const SLUG = /^[\w.-]+\/[\w.-]+$/;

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
	/** Null: defined, but its harness cannot be used yet. */
	readonly executors: Readonly<Record<string, Executor | null>>;
	readonly repos: readonly Home[];
	readonly bins: { readonly claude: string; readonly gh: string; readonly git: string };
}

export const machineFile = (home: string): string => join(home, "config.yaml");

export function parseMachine(text: string): Checked<MachineConfig> {
	const yaml = parseYaml(text);
	if ("problems" in yaml) return yaml;
	const s = new Shape();
	const raw = s.map(yaml.ok, "the config", ["cap", "pollSeconds", "retentionDays", "executors", "repos", "bins"], ["runner", "herdr", "briefingMaxBytes"]);
	const bins = s.map(raw.bins, "bins", ["claude", "gh", "git"], ["pi"]);
	const claude = s.text(bins.claude, "bins.claude", "claude");
	const executors: Record<string, Executor | null> = {};
	for (const [name, value] of Object.entries(s.map(raw.executors, "executors", null))) {
		const at = `executors.${name}`;
		const fields = s.map(value, at, ["harness", "model", "thinking"]);
		const harness = s.oneOf(fields.harness, `${at}.harness`, ["claude", "pi"], "claude");
		const model = s.text(fields.model, `${at}.model`);
		const thinking = s.oneOf(fields.thinking, `${at}.thinking`, ["off", "low", "medium", "high", "xhigh", "max"], "medium");
		executors[name] = harness === "claude" ? { harness, model, effort: thinking === "off" ? "low" : thinking, bin: claude } : null;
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
		executors,
		repos,
		bins: { claude, gh: s.text(bins.gh, "bins.gh", "gh"), git: s.text(bins.git, "bins.git", "git") },
	});
}

export function loadMachine(home: string): Checked<MachineConfig> {
	const path = machineFile(home);
	if (!existsSync(path)) return { problems: [`there is no ${path}. It names the executors and the repos of this machine, for example:\n\n${MACHINE_EXAMPLE}`] };
	const parsed = parseMachine(readFileSync(path, "utf8"));
	return "ok" in parsed ? parsed : { problems: parsed.problems.map((problem) => `${path}: ${problem}`) };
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
	/** Rule files, as paths in the repo. The ones every repo may have are found by themselves. */
	readonly rules: readonly string[];
	/** Whether a PR waits for CI. */
	readonly ci: boolean;
}

export function parseRepo(text: string): Checked<RepoConfig> {
	const yaml = parseYaml(text);
	if ("problems" in yaml) return yaml;
	const s = new Shape();
	const raw = s.map(yaml.ok, "the config", ["label", "base", "roles", "checks", "limits", "ports", "protected", "rules", "ci", "members"], ["web"]);
	const roles = s.map(raw.roles, "roles", ["builder", "reviewer"]);
	const chain = (role: Role): readonly string[] => {
		const names = typeof roles[role] === "string" ? [roles[role]] : s.texts(roles[role], `roles.${role}`);
		if (names.length === 0) s.problems.push(`roles.${role} must name an executor of the machine config, or a list of them`);
		return names;
	};
	const limits = s.map(raw.limits, "limits", ["runMinutes", "stallMinutes", "retries", "continues", "reviewRounds", "sameFindingRounds", "ciMinutes", "silentMinutes"]);
	const limit = (name: string, fallback: number, least = 1): number => s.count(limits[name], `limits.${name}`, fallback, least);
	const ports = s.map(raw.ports, "ports", ["base", "step"]);
	if (Array.isArray(raw.members) ? raw.members.length > 0 : raw.members) s.problems.push("it lists members: this version works on one repo at a time, and cannot keep a home's details out of the members' PRs yet");
	if (raw.ci !== undefined && typeof raw.ci !== "boolean") s.problems.push("ci must be true or false");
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
		ci: raw.ci !== false,
	});
}

const RULE_FILES = ["AGENTS.md", "CLAUDE.md"];

/** The config as committed, never the dev's own copy. Read from the last fetch, so it is there without a network. */
export async function loadRepo(git: Git, { slug, path }: Home): Promise<Checked<RepoConfig>> {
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
	for (const ref of ["origin/HEAD", "origin/main", "origin/master"]) {
		const text = await read(ref);
		if (text === null) continue;
		const first = parse(text, ref);
		if ("problems" in first) return first;
		const base = `origin/${first.ok.base}`;
		const own = base === ref ? text : await read(base);
		if (own === null) return { problems: [`${slug}: ${REPO_FILE} names the base ${first.ok.base}, and ${base} has no ${REPO_FILE}`] };
		const config = parse(own, base);
		if ("problems" in config) return config;
		const found = (await git(path, "ls-tree", "--name-only", base, ...RULE_FILES)).split("\n").filter(Boolean);
		return { ok: { ...config.ok, rules: [...new Set([...found, ...config.ok.rules])] } };
	}
	return { problems: [`${slug} has no ${REPO_FILE} on its default branch. The least it needs:\n\nroles: { builder: [strong], reviewer: [fast] }\nchecks: ["bun test"]`] };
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
