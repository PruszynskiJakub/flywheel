/** What is in place already for a repo: in the clone, on GitHub and in the machine config. Changes nothing but what a fetch does. */
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Exec } from "../exec.ts";
import { type Api, githubApi } from "../forge/api.ts";
import { github } from "../forge/github.ts";
import { type Git, gitWith } from "../git/git.ts";
import { loadMachine, loadRepo, machineFile, type MachineConfig, parseMachine, parseRepo, REPO_FILE, type RepoConfig } from "../intake/config.ts";
import type { Pr, Sha } from "../kernel/fact.ts";
import { newMachine, suggestChecks } from "./rules.ts";

export const SETUP_BRANCH = "flywheel-setup";

/** The PR that sets this repo up, while it is open. */
export const setupPull = (forge: Pick<ReturnType<typeof github>, "openPull">, slug: string): Promise<Pr | null> => forge.openPull(slug, SETUP_BRANCH);

/** For a repo without a setup file: the PR that its dev has yet to merge. Null also when GitHub cannot be asked. */
export const awaitedPull = (forge: Pick<ReturnType<typeof github>, "openPull">, slug: string): Promise<Pr | null> => setupPull(forge, slug).catch(() => null);

export interface Machine {
	readonly file: string;
	/** Null: there is no file yet. */
	readonly text: string | null;
	readonly config: Pick<MachineConfig, "executors" | "repos">;
	readonly executors: readonly string[];
	readonly git: Git;
	readonly api: Api;
	/** How `gh` is called. */
	readonly gh: string;
}

/** The machine's side, which needs no repo. Throws when nothing can be run with it. */
export function lookAtMachine(home: string, exec: Exec): Machine {
	const file = machineFile(home);
	const made = existsSync(file);
	if (!made && lstatSync(file, { throwIfNoEntry: false })) throw new Error(`${file} is a link to a file that is not there. Make that file, or remove the link.`);
	const loaded = made ? loadMachine(home) : parseMachine(newMachine({ slug: "a/b", path: "/" }));
	if ("problems" in loaded) throw new Error(`The machine config is wrong. Put it right, then run this again:\n${loaded.problems.join("\n")}`);
	const { executors, repos, bins } = loaded.ok;
	const names = Object.keys(executors);
	if (names.length === 0) throw new Error(`${file} names no executor, so nobody could build or review. Add one under \`executors:\`, for example:\n\n  strong: { harness: claude, model: opus, thinking: high }`);
	return { file, text: made ? readFileSync(file, "utf8") : null, config: { executors, repos: made ? repos : [] }, executors: names, git: gitWith(exec, bins.git), api: githubApi(exec, bins.gh), gh: bins.gh };
}

/** Where `origin` leads, whichever way it is written. Null for what names no host, such as a folder. */
export function addressOf(origin: string): { readonly host: string; readonly path: string } | null {
	const found = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/+(.+)$/i.exec(origin) ?? /^(?:[^@/]+@)?([^/:]+):(?!\/\/)\/*(.+)$/.exec(origin);
	return found ? { host: found[1] as string, path: (found[2] as string).replace(/\/+$/, "").replace(/\.git$/, "") } : null;
}

/** `owner/name` of an origin on GitHub. A host without a dot is taken for an SSH alias, which only GitHub can confirm. */
export function slugOf(origin: string): string {
	const address = addressOf(origin);
	// Without the address itself, which may hold a password.
	if (!address) throw new Error("The `origin` of this repo is no address on GitHub. A home has to be on GitHub, as its issues are there.");
	const { host, path } = address;
	if (host.includes(".") && host.toLowerCase() !== "github.com") throw new Error(`The \`origin\` of this repo is on ${host}. A home has to be on GitHub, as its issues are there. A repo elsewhere can be a member of one.`);
	if (!/^[\w.-]+\/[\w.-]+$/.test(path)) throw new Error("The `origin` of this repo does not end in owner/name. A home has to be on GitHub, as its issues are there.");
	return path;
}

/** The root of the dev's own clone, also from a subfolder or a linked worktree. */
async function rootOf(git: Git, cwd: string): Promise<string> {
	if (!existsSync(cwd)) throw new Error(`There is no folder ${cwd}.`);
	const top = await git(cwd, "rev-parse", "--show-toplevel").catch((error: Error) => {
		if (/not a git repository|must be run in a work tree/i.test(error.message)) throw new Error(`${realpathSync(cwd)} is not in a git repository with a checkout. Run \`flywheel init\` in your clone of the repo, or give it the path of one.`);
		throw error;
	});
	const [own, common] = (await git(top, "rev-parse", "--git-dir", "--git-common-dir")).split("\n").map((dir) => realpathSync(resolve(top, dir)));
	if (own === common) return realpathSync(top);
	const main = (await git(top, "worktree", "list", "--porcelain")).split("\n\n")[0]?.split("\n") ?? [];
	if (main.includes("bare")) throw new Error("This is a worktree of a bare repository. Flywheel needs a clone with a checkout of its own: run `flywheel init` in one.");
	return realpathSync((main[0] ?? "").replace(/^worktree /, ""));
}

interface RawRepo {
	readonly full_name: string;
	readonly private: boolean;
	readonly archived: boolean;
	readonly default_branch: string;
	readonly permissions?: { readonly push?: boolean };
}

/** The repo as GitHub knows it, or why Flywheel cannot work with it. */
async function askGitHub({ api, gh }: Machine, exec: Exec, slug: string): Promise<RawRepo> {
	if ((await exec({ argv: [gh, "--version"] })).code === 127) throw new Error(`\`${gh}\`, the GitHub CLI, cannot be started. Install it from https://cli.github.com, and sign in with \`gh auth login\`.`);
	const repo = await api<RawRepo>("GET", `repos/${slug}`).catch((error: Error) => {
		const why = error.message;
		if (/gh auth login|HTTP 401/i.test(why)) throw new Error(`You are not signed in to GitHub. Run \`gh auth login\`, then this again.\n${why}`);
		if (/HTTP 404/.test(why)) throw new Error(`GitHub knows no ${slug}, or does not show it to your account. Look at \`git remote -v\` and \`gh auth status\`.\n${why}`);
		throw new Error(`GitHub could not be asked about ${slug}. Nothing was changed: try again later.\n${why}`);
	});
	if (repo.archived) throw new Error(`${repo.full_name} is archived, so nobody can push to it. Unarchive it in its settings on GitHub first.`);
	if (repo.permissions?.push !== true) throw new Error(`Your account may not push to ${repo.full_name}. Ask its owner for the right to write, or sign in as somebody else with \`gh auth login\`.`);
	return repo;
}

/** A setup that somebody has written already. It is used as it is. */
export interface Setup {
	readonly from: "default" | "pull" | "checkout";
	readonly text: string;
	readonly config: RepoConfig;
}

export interface Look {
	readonly root: string;
	/** As GitHub writes it. */
	readonly slug: string;
	readonly isPublic: boolean;
	/** The default branch, and where it is on GitHub. */
	readonly base: string;
	readonly tip: Sha;
	readonly machine: Machine;
	/** Whether the machine config has the repo. */
	readonly listed: boolean;
	readonly setup: Setup | null;
	readonly pull: Pr | null;
	/** Where the setup branch is on GitHub, when no PR is open from it. */
	readonly leftBranch: Sha | null;
	/** Whether the clone's `origin/HEAD` is the default branch: Flywheel reads the setup through it. */
	readonly pointed: boolean;
	readonly labels: readonly string[];
	readonly hasWorkflow: boolean;
	readonly suggested: readonly string[];
}

export const labelsOf = async (api: Api, slug: string): Promise<string[]> => (await api.all<{ name: string }>(`repos/${slug}/labels`)).map(({ name }) => name.toLowerCase());

const lines = (text: string): string[] => text.split("\n").filter(Boolean);
const real = (path: string): string => (existsSync(path) ? realpathSync(path) : resolve(path));

/** Gathers it all, or throws the reason why this repo cannot be served. */
export async function look(machine: Machine, exec: Exec, cwd: string): Promise<Look> {
	const { git, api } = machine;
	const root = await rootOf(git, cwd);
	// As it is written in the clone: git's own `insteadOf` may lead anywhere.
	const origin = await git(root, "config", "--get", "remote.origin.url").catch(() => "");
	if (!origin) throw new Error(`The clone in ${root} has no \`origin\`. Push the repo to GitHub first, for example with \`gh repo create --source .\`.`);
	const { full_name: slug, private: hidden, default_branch: base } = await askGitHub(machine, exec, slugOf(origin));

	const entries = machine.config.repos.filter((repo) => repo.slug.toLowerCase() === slug.toLowerCase());
	if (entries.length > 0 && !entries.some(({ path }) => real(path) === root)) throw new Error(`${machine.file} has ${slug} with another path:\n  there: ${entries[0]?.path}\n  here:  ${root}\nRun \`flywheel init\` there, or change the path in that file.`);

	await git.remote(root, "fetch", "--quiet", "origin").catch((error: Error) => {
		throw new Error(`\`origin\` could not be fetched, and Flywheel has to fetch it all the time without anybody typing a password:\n${error.message}`);
	});
	const ref = `refs/remotes/origin/${base}`;
	const heads = new Map(lines(await git.remote(root, "ls-remote", "--heads", "origin")).map((line) => line.split("\t").reverse() as [string, Sha]));
	if (heads.size === 0) throw new Error(`${slug} is empty on GitHub. Push a first commit, then run this again.`);
	if (!(await git.ask(root, "rev-parse", "--verify", "--quiet", ref))) throw new Error(`This clone does not fetch \`${base}\`, the default branch of ${slug}. See \`git config --get-all remote.origin.fetch\`.`);
	const tip = await git(root, "rev-parse", ref);

	/** Null when the commit has no such file. */
	const read = async (sha: Sha, file: string): Promise<string | null> => ((await git(root, "ls-tree", "--name-only", sha, file)) ? git(root, "show", `${sha}:${file}`) : null);
	const usable = (config: RepoConfig, where: string): RepoConfig => {
		if (!hidden && !config.public) throw new Error(`${slug} is public, and ${where} does not say \`public: true\`. Strangers can write to the agents there, for example in comments on an issue. If Flywheel may work there anyway, add that line yourself: \`flywheel init\` changes no setup that is there.`);
		return config;
	};
	const wrong = (where: string, problems: readonly string[]): Error => new Error(`${where} is wrong. Put it right first: \`flywheel init\` changes no setup that is there.\n${problems.join("\n")}`);
	/** One that has yet to reach the default branch. */
	const parsed = async (text: string, where: string): Promise<RepoConfig> => {
		const config = parseRepo(text);
		if ("problems" in config) throw wrong(where, config.problems);
		const onto = config.ok.base;
		if (onto !== base && !(heads.has(`refs/heads/${onto}`) && (await read(heads.get(`refs/heads/${onto}`) as Sha, REPO_FILE)))) throw wrong(where, [`it names the base \`${onto}\`, which has no ${REPO_FILE}, and the default branch is \`${base}\``]);
		return usable(config.ok, where);
	};

	const forge = github(api);
	const there = await read(tip, REPO_FILE);
	let setup: Setup | null = null;
	let pull: Pr | null = null;
	let leftBranch: Sha | null = null;
	if (there !== null) {
		const where = `${REPO_FILE} on \`${base}\``;
		const config = await loadRepo(git, { slug, path: root }, [`origin/${base}`]);
		if ("problems" in config) throw wrong(where, config.problems);
		setup = { from: "default", text: there, config: usable(config.ok, where) };
	} else {
		pull = await setupPull(forge, slug);
		const branch = heads.get(`refs/heads/${SETUP_BRANCH}`) ?? null;
		if (branch) await git.remote(root, "fetch", "--quiet", "--no-tags", "origin", `refs/heads/${SETUP_BRANCH}`);
		if (pull) {
			const text = branch && (await read(branch, REPO_FILE));
			if (!text) throw new Error(`The setup PR ${pull.url} has no ${REPO_FILE}. Close it or put it right, then run this again.`);
			setup = { from: "pull", text, config: await parsed(text, `${REPO_FILE} in the setup PR ${pull.url}`) };
		} else {
			if (branch) {
				const since = await git(root, "merge-base", tip, branch).catch(() => null);
				const changed = since === null ? null : lines(await git(root, "diff", "--name-only", "--no-renames", since, branch));
				if (!changed?.every((file) => file === REPO_FILE)) throw new Error(`${slug} has a branch \`${SETUP_BRANCH}\` that changes more than ${REPO_FILE}, so it is not touched. Rename or delete it on GitHub, then run this again.`);
				leftBranch = branch;
			}
			const file = join(root, REPO_FILE);
			if (existsSync(file)) {
				const text = readFileSync(file, "utf8");
				setup = { from: "checkout", text, config: await parsed(text, file) };
			}
		}
		// The commit is the dev's. Git says itself what is missing.
		if (!pull) await git(root, "var", "GIT_COMMITTER_IDENT");
	}

	return {
		root,
		slug,
		isPublic: !hidden,
		base,
		tip,
		machine,
		listed: entries.length > 0,
		setup,
		pull,
		leftBranch,
		pointed: (await git(root, "symbolic-ref", "--quiet", "refs/remotes/origin/HEAD").catch(() => "")) === ref,
		labels: await labelsOf(api, slug),
		hasWorkflow: (await git(root, "ls-tree", "--name-only", tip, ".github/workflows/")) !== "",
		suggested: suggestChecks(await read(tip, "package.json"), lines(await git(root, "ls-tree", "--name-only", tip))),
	};
}
