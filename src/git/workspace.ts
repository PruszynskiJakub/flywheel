import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { type Exec, exec as plainExec } from "../exec.ts";
import type { RepoName, Revision, Sha } from "../kernel/fact.ts";
import { codeCrossings, isOurs, textCrossings, type Wall } from "../wall.ts";
import { secretsIn } from "../secrets.ts";
import { copyHooks } from "../run/sandbox.ts";
import type { Git } from "./git.ts";

/** Where one repo of a story lives. */
export interface Site {
	readonly name: RepoName;
	/** A clone with an `origin`. The story gets a clone of its own from it, and its commits come back here. This one's checkout is not touched. */
	readonly clone: string;
	/** Where to clone it from when there is no clone yet. Null: the clone is the dev's, and has to be there. */
	readonly origin: string | null;
	/** The branch its PR targets. */
	readonly base: string;
	/** False for a reference, and for a repo whose PR has merged. */
	readonly writable: boolean;
	/** Files only code writes (handoffs.md, review.md). A revision's content leaves them out. */
	readonly own: readonly string[];
	/** What its commits must not give away. Null for the home itself. */
	readonly wall: Wall | null;
}

/** A story's folder: one clone per repo, `<dir>/<name>`. Agents work in them, so what is in there is not trusted. */
export interface Workspace {
	readonly dir: string;
	/** The story branch, the same in every repo. */
	readonly branch: string;
	readonly sites: readonly Site[];
}

export const pathOf = (ws: Workspace, name: RepoName): string => join(ws.dir, name);

function siteOf(ws: Workspace, name: RepoName): Site {
	const site = ws.sites.find((s) => s.name === name);
	if (!site) throw new Error(`the story has no repo ${name}`);
	return site;
}

/** For work that goes on beside other work. */
export interface Background {
	/** Says when to give up. */
	readonly signal: AbortSignal;
	/** Waits until nobody else works on the same thing. */
	readonly inTurn: <T>(what: string, work: () => Promise<T>) => Promise<T>;
	/** Waits for something that may as well go on when all else is given up. */
	readonly leave: <T>(work: Promise<T>) => Promise<T>;
}
const ALONE: Background = { signal: new AbortController().signal, inTurn: (_, work) => work(), leave: (work) => work };

/** What works on files that agents have written. */
export interface Inside {
	readonly git: Git;
	readonly exec: Exec;
}
/** `reads`: more folders that it has to see. */
export type Within = (ws: Workspace, reads?: readonly string[]) => Inside;

/** Next to the repos in a story's folder: the home folder of its agents' commands, and that of Flywheel's own in there. */
export const agentHome = (dir: string): string => join(dir, ".home");
export const hostHome = ({ dir }: Pick<Workspace, "dir">): { readonly home: string; readonly tmp: string } => ({ home: join(dir, ".host"), tmp: join(dir, ".host", "tmp") });

/** Where a story's commits are kept in the repo's clone: out of reach of the agents, and safe when the story's folder goes. */
const keptAt = (branch: string): string => `refs/flywheel/${branch}`;
const specAt = (branch: string): string => `refs/flywheel-spec/${branch}`;

const WRITE = 'mkdir -p -- "$(dirname -- "$1")" && cat > "$1"';

/**
 * Every operation is safe to repeat, and none of them drops a commit. `own`: tokens of this machine, which no push may
 * hold. `within` gives the git that works in the story's own clones: it runs in the sandbox, as what an agent left there
 * may run with it. What a story has changed is only judged from the commits in the repo's clone.
 */
export function workspaces(git: Git, own: () => Promise<readonly string[]> = async () => [], within: Within = () => ({ git, exec: plainExec })) {
	const lines = (text: string): string[] => (text === "" ? [] : text.split("\n"));
	const exists = (cwd: string, ref: string): Promise<boolean> => git.ask(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
	const isAncestor = (cwd: string, old: string, young: string): Promise<boolean> => git.ask(cwd, "merge-base", "--is-ancestor", old, young);

	/** Cloned next door and then moved, so a clone that is there is a whole one. The dev commits as in the home. */
	async function haveClone({ clone, origin, name }: Site, ws: Workspace, git: Git): Promise<void> {
		if (existsSync(clone)) return;
		if (origin === null) throw new Error(`${clone} does not exist`);
		const fresh = `${clone}.new`;
		rmSync(fresh, { recursive: true, force: true });
		mkdirSync(dirname(clone), { recursive: true });
		await git.remote(dirname(clone), "clone", "--quiet", "--no-checkout", origin, fresh);
		const other = ws.sites.find((site) => site.name !== name && site.origin === null)?.clone;
		for (const key of other ? ["user.name", "user.email"] : []) {
			if (await git.ask(other as string, "config", "--get", key)) await git(fresh, "config", key, await git(other as string, "config", "--get", key));
		}
		renameSync(fresh, clone);
	}

	/** The dev, or a push of another story, may be changing the same refs. Then git gives up at once. */
	async function fetchAll(clone: string, tries = 3): Promise<void> {
		try {
			await git.remote(clone, "fetch", "origin", "--prune");
		} catch (error) {
			if (tries <= 1 || !/cannot lock ref|unable to (create|lock)/i.test(String(error))) throw error;
			await Bun.sleep(500);
			await fetchAll(clone, tries - 1);
		}
	}

	/** Brings the story's commits to the repo's clone. Git keeps this safe to do with a repo that is not trusted. Returns where the story branch is. */
	async function collect(ws: Workspace, name: RepoName): Promise<Sha> {
		const [path, { clone }, kept] = [pathOf(ws, name), siteOf(ws, name), keptAt(ws.branch)];
		if (existsSync(join(path, ".git"))) {
			// It would point whoever runs git in there to another config.
			rmSync(join(path, ".git", "commondir"), { force: true });
			await git(clone, "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", path, `+refs/heads/${ws.branch}:${kept}`);
		}
		await showBranch(clone, ws.branch);
		return git(clone, "rev-parse", kept);
	}

	/** The same for a clone that may never have had the branch: one of a reference, or made after its PR had merged. */
	async function collectAny(ws: Workspace, name: RepoName): Promise<void> {
		const path = pathOf(ws, name);
		if (existsSync(join(path, ".git")) && (await git(siteOf(ws, name).clone, "ls-remote", path, `refs/heads/${ws.branch}`)) !== "") await collect(ws, name);
	}

	/** The same branch for people to look at. When they have it checked out, it stays as it is. */
	const showBranch = (clone: string, branch: string): Promise<unknown> => git(clone, "branch", "--force", "--no-track", branch, keptAt(branch)).catch(() => null);

	/** Makes sure that the clone has a commit that an agent has just made. */
	async function have(ws: Workspace, name: RepoName, sha: Sha): Promise<string> {
		const { clone } = siteOf(ws, name);
		if (!(await exists(clone, sha))) await collect(ws, name);
		return clone;
	}

	/** Points the clone's record of the story branch at the furthest work known: here, on origin, or a fresh start from the base. */
	async function placeBranch({ clone, base, name }: Site, branch: string, takesTheirs: boolean): Promise<void> {
		const [kept, remote] = [keptAt(branch), `refs/remotes/origin/${branch}`];
		// Before stories had clones of their own, the branch was the only record.
		const here = (await exists(clone, kept)) ? kept : (await exists(clone, `refs/heads/${branch}`)) ? `refs/heads/${branch}` : null;
		const there = await exists(clone, remote);
		let start = here ?? (there ? remote : `refs/remotes/origin/${base}`);
		// What others pushed is left for `mergeTheirs`, which tells what came in.
		if (here && there && !takesTheirs && !(await isAncestor(clone, remote, here))) {
			if (!(await isAncestor(clone, here, remote))) throw new Error(`${name}: ${branch} and origin/${branch} have gone different ways`);
			start = remote;
		}
		await git(clone, "update-ref", kept, await git(clone, "rev-parse", start));
		await showBranch(clone, branch);
	}

	/** The refs that a story's clone has of origin. */
	async function refspecs({ clone, base }: Site, branch: string): Promise<string[]> {
		const seen = [base, ...((await exists(clone, `refs/remotes/origin/${branch}`)) ? [branch] : [])];
		return seen.map((name) => `+refs/remotes/origin/${name}:refs/remotes/origin/${name}`);
	}

	/** A story's clone at `fresh`, where no agent has been yet. It shares nothing with the clone it comes from, and has no login. */
	async function cloneFor(ws: Workspace, site: Site, fresh: string, files: boolean, git: Git): Promise<void> {
		const { clone, writable } = site;
		rmSync(fresh, { recursive: true, force: true });
		mkdirSync(fresh, { recursive: true });
		await git(fresh, "init", "--quiet", "--template=");
		const theirs = resolve(clone, await git(clone, "rev-parse", "--git-common-dir"));
		copyHooks(join(theirs, "hooks"), join(fresh, ".git", "hooks"));
		mkdirSync(join(fresh, ".git", "info"), { recursive: true });
		// The dev's own settings are not in the sandbox, and the clone's are locked there.
		for (const key of ["user.name", "user.email", "filter.lfs.clean", "filter.lfs.smudge", "filter.lfs.process", "filter.lfs.required"]) {
			if (await git.ask(clone, "config", "--get", key)) await git(fresh, "config", key, await git(clone, "config", "--get", key));
		}
		if (await git.ask(clone, "config", "--local", "--get", "core.hooksPath")) {
			const hooks = await git(clone, "config", "--local", "--get", "core.hooksPath");
			if (!isAbsolute(hooks)) await git(fresh, "config", "core.hooksPath", hooks);
		}
		await git(fresh, "config", "gc.auto", "0");
		await git(fresh, "remote", "add", "origin", (await git(clone, "remote", "get-url", "origin")).replace(/^(https?:\/\/)[^@/]*@/, "$1"));
		await git(fresh, "fetch", "--quiet", "--update-shallow", clone, ...(await refspecs(site, ws.branch)), ...(writable ? [`+${keptAt(ws.branch)}:refs/heads/${ws.branch}`] : []));
		if (!files) await git(fresh, "symbolic-ref", "HEAD", `refs/heads/${ws.branch}`);
		else await git(fresh, "checkout", "--quiet", ...(writable ? [ws.branch] : ["--detach", `origin/${site.base}`]));
	}

	/** Tells a story's clone what origin has by now. */
	async function refresh(ws: Workspace, site: Site): Promise<Git> {
		const { clone, base } = site;
		const inside = within(ws, [resolve(clone, await git(clone, "rev-parse", "--git-common-dir")), clone]).git;
		const path = pathOf(ws, site.name);
		const specs = await refspecs(site, ws.branch);
		await inside(path, "fetch", "--quiet", "--update-shallow", clone, ...specs);
		if (specs.length === 1 && ws.branch !== base) await inside(path, "update-ref", "-d", `refs/remotes/origin/${ws.branch}`);
		return inside;
	}

	async function checkOut(ws: Workspace, site: Site, takesTheirs: boolean, brief: Git): Promise<void> {
		const path = pathOf(ws, site.name);
		const fresh = `${path}.new`;
		const at = join(path, ".git");
		const takeOver = async (): Promise<void> => {
			renameSync(join(fresh, ".git"), at);
			rmSync(fresh, { recursive: true, force: true });
			await within(ws).git(path, "reset", "--quiet");
		};
		// It died in the middle of that.
		if (existsSync(path) && !existsSync(at) && existsSync(join(fresh, ".git"))) await takeOver();
		// A story that began before each had clones of its own: a worktree, whose `.git` is a file.
		const old = existsSync(at) && statSync(at).isFile();
		if (existsSync(path) && !(old && !site.writable)) {
			const inside = old ? git : within(ws).git;
			if (!site.writable) {
				// A merged one is another's from now on, but its last commits are kept.
				await collectAny(ws, site.name);
				const there = await refresh(ws, site);
				await there(path, "checkout", "--quiet", "--force", "--detach", `origin/${site.base}`);
				await there(path, "clean", "--quiet", "--force", "-d");
				return;
			}
			// It carries the story's work, committed or not. Leave it as it is.
			const on = await inside(path, "branch", "--show-current");
			if (on !== ws.branch) throw new Error(`${path} is on ${on || "no branch (a rebase left open?)"}, not on ${ws.branch}; it may hold work, so it is not touched`);
			if (!old) return void (await refresh(ws, site));
			await placeBranch(site, ws.branch, true);
			await cloneFor(ws, site, fresh, false, brief);
			rmSync(at);
			await git(site.clone, "worktree", "prune");
			return takeOver();
		}
		rmSync(path, { recursive: true, force: true });
		if (site.writable) await placeBranch(site, ws.branch, takesTheirs);
		// Made next door and then moved, so a folder at `path` is always a complete one.
		await cloneFor(ws, site, fresh, true, brief);
		renameSync(fresh, path);
	}

	/** An agent may have switched. What is committed elsewhere would never reach the PR. */
	async function onStoryBranch(ws: Workspace, name: RepoName): Promise<void> {
		const on = await within(ws).git(pathOf(ws, name), "branch", "--show-current");
		if (on !== ws.branch) throw new Error(`${name} is on ${on || "no branch"}, not on ${ws.branch}`);
	}

	const unmerged = async (inside: Git, path: string): Promise<string[]> => lines(await inside(path, "diff", "--name-only", "--diff-filter=U"));

	/** Merges a ref into the story branch. Returns the files left in conflict, with the merge open for the builder to finish. */
	async function merge(inside: Git, path: string, ref: string): Promise<string[]> {
		if ((await inside.ask(path, "rev-parse", "--verify", "--quiet", "MERGE_HEAD^{commit}")) || (await inside.ask(path, "merge-base", "--is-ancestor", ref, "HEAD"))) return unmerged(inside, path);
		try {
			await inside(path, "merge", "--no-edit", ref);
			return [];
		} catch (error) {
			const conflicts = await unmerged(inside, path);
			if (conflicts.length === 0) throw error;
			return conflicts;
		}
	}

	return {
		/**
		 * Fetches every repo and checks each out: writable ones on the story branch, the others at their base.
		 * `takesTheirs`: `mergeTheirs` comes next, so a branch that others pushed to is no trouble. `signal` cuts off only
		 * what works on folders that nobody uses yet. A fetch into a clone would leave lock files there, so it is left to
		 * end by itself. The rest is short, and is waited for.
		 */
		async prepare(ws: Workspace, takesTheirs = false, { signal, inTurn, leave }: Background = ALONE): Promise<void> {
			const brief = git.until(signal);
			for (const site of ws.sites) {
				await inTurn(site.clone, () => haveClone(site, ws, brief));
				await leave(inTurn(site.clone, () => fetchAll(site.clone)));
				// This only reads what others may be fetching, and writes refs of its own, so nobody waits for it.
				signal.throwIfAborted();
				await checkOut(ws, site, takesTheirs, brief);
			}
		},

		/**
		 * Merges the base, as last fetched, into the story branch. Returns the files left in conflict, with
		 * the merge open for the builder to finish. A merge that is already open is left as it is.
		 */
		async mergeBase(ws: Workspace, name: RepoName): Promise<string[]> {
			return merge(within(ws).git, pathOf(ws, name), `origin/${siteOf(ws, name).base}`);
		},

		/** Takes in what others pushed to the story branch, in the same way. Null when they pushed nothing. */
		async mergeTheirs(ws: Workspace, name: RepoName): Promise<string[] | null> {
			const [path, theirs, inside] = [pathOf(ws, name), `origin/${ws.branch}`, within(ws).git];
			if (!(await inside.ask(path, "rev-parse", "--verify", "--quiet", `refs/remotes/${theirs}^{commit}`)) || (await inside.ask(path, "merge-base", "--is-ancestor", theirs, "HEAD"))) return null;
			return merge(inside, path, theirs);
		},

		/** Changed, untracked and unmerged files in the writable repos, as `<repo>/<path>`. */
		async unclean(ws: Workspace): Promise<string[]> {
			const out: string[] = [];
			const inside = within(ws).git;
			for (const { name } of ws.sites.filter((site) => site.writable)) {
				const path = pathOf(ws, name);
				const files = lines(await inside(path, "status", "--porcelain", "--untracked-files=all")).map((line) => `${name}/${line.slice(3)}`);
				out.push(...files);
				if (files.length === 0 && (await inside.ask(path, "rev-parse", "--verify", "--quiet", "MERGE_HEAD^{commit}"))) out.push(`${name}/ (a merge that is not committed)`);
			}
			return out;
		},

		/** Brings the commits of every writable repo to its clone. */
		async collect(ws: Workspace): Promise<void> {
			for (const { name } of ws.sites.filter((site) => site.writable)) await collect(ws, name);
		},

		/** Whether the clone has a commit. */
		has: (ws: Workspace, name: RepoName, sha: Sha): Promise<boolean> => exists(siteOf(ws, name).clone, sha),

		/** The commit each writable repo is at. */
		async heads(ws: Workspace): Promise<Record<RepoName, Sha>> {
			const out: Record<RepoName, Sha> = {};
			for (const { name } of ws.sites.filter((site) => site.writable)) out[name] = await collect(ws, name);
			return out;
		},

		/** The revision the writable repos are at. Refused while anything is not committed: proof would be about something else. */
		async revision(ws: Workspace): Promise<Revision> {
			const dirty = await this.unclean(ws);
			if (dirty.length > 0) throw new Error(`not committed: ${dirty.join(", ")}`);
			for (const { name } of ws.sites.filter((site) => site.writable)) await onStoryBranch(ws, name);
			const heads = await this.heads(ws);
			const content = createHash("sha256");
			for (const site of ws.sites.filter((s) => s.writable).sort((a, b) => (a.name < b.name ? -1 : 1))) {
				// Each entry is "<mode> <type> <object>\t<path>": what is in the tree, not how it got there.
				const tree = (await git(site.clone, "ls-tree", "-r", "-z", "--full-tree", heads[site.name] as Sha)).split("\0");
				const work = tree.filter((entry) => entry !== "" && !site.own.includes(entry.slice(entry.indexOf("\t") + 1)));
				content.update(JSON.stringify([site.name, work]));
			}
			return { heads, content: content.digest("hex") };
		},

		/** Writes files whole and commits just those. When the branch already has them, nothing happens. */
		async commit(ws: Workspace, name: RepoName, files: Readonly<Record<string, string>>, message: string): Promise<void> {
			await onStoryBranch(ws, name);
			const path = pathOf(ws, name);
			const names = Object.keys(files);
			const { git: inside, exec } = within(ws);
			for (const [file, text] of Object.entries(files)) {
				// An agent may have put a link there, so the sandbox has to be what follows it.
				const { code, stderr } = await exec({ argv: ["sh", "-c", WRITE, "sh", join(path, file)], cwd: path, stdin: text });
				if (code !== 0) throw new Error(`cannot write ${name}/${file}: ${stderr.trim()}`);
			}
			await inside(path, "add", "--", ...names);
			if (await inside.ask(path, "diff", "--cached", "--quiet", "HEAD", "--", ...names)) return;
			await inside(path, "commit", "--message", message, "--", ...names);
		},

		/** Brings a folder's files, as they are at `sha`, onto the story branch. Files the branch has besides them stay. */
		async carry(ws: Workspace, name: RepoName, sha: Sha, folder: string, message: string): Promise<void> {
			await onStoryBranch(ws, name);
			const path = pathOf(ws, name);
			const { clone } = siteOf(ws, name);
			const files = lines(await git(clone, "ls-tree", "-r", "--name-only", "--full-tree", sha, `${folder}/`));
			if (files.length === 0) throw new Error(`${folder} is not in ${sha}`);
			await git(clone, "update-ref", specAt(ws.branch), sha);
			const inside = within(ws, [resolve(clone, await git(clone, "rev-parse", "--git-common-dir")), clone]).git;
			await inside(path, "fetch", "--quiet", "--no-tags", "--update-shallow", clone, `+${specAt(ws.branch)}:refs/flywheel-spec`);
			if (await inside.ask(path, "diff", "--quiet", sha, "HEAD", "--", ...files)) return;
			await inside(path, "checkout", sha, "--", ...files);
			await inside(path, "commit", "--message", message, "--", ...files);
		},

		/** A committed file. Read from the repo's clone, so it is there after the story's folder is gone. */
		fileAt: async (ws: Workspace, name: RepoName, sha: Sha, file: string): Promise<string> => git(await have(ws, name, sha), "show", `${sha}:${file}`),

		/** Whether the story branch has any commit of its own. */
		hasWork: async (ws: Workspace, name: RepoName): Promise<boolean> => (await git(siteOf(ws, name).clone, "rev-list", "--count", `origin/${siteOf(ws, name).base}..${await collect(ws, name)}`)) !== "0",

		/**
		 * Files the story changed, as they are now, that are not as the base has them either. Compared with where the
		 * branch began and with where the base is now, so that a merge of the base, or going back to it, is no change.
		 */
		async changed(ws: Workspace, name: RepoName): Promise<string[]> {
			const { clone } = siteOf(ws, name);
			const base = `origin/${siteOf(ws, name).base}`;
			const head = await collect(ws, name);
			const names = async (range: string[]): Promise<string[]> => (await git(clone, "diff", "--name-only", "--no-renames", "-z", ...range, "--")).split("\0").filter(Boolean);
			const now = new Set(await names([base, head]));
			return (await names([`${base}...${head}`])).filter((file) => now.has(file));
		},

		/** A file as the base has it. Null when it has none. */
		async baseFile(ws: Workspace, name: RepoName, file: string): Promise<string | null> {
			const { clone, base } = siteOf(ws, name);
			return (await git(clone, "ls-tree", "--name-only", `origin/${base}`, "--", file)) === "" ? null : git(clone, "show", `origin/${base}:${file}`);
		},

		/**
		 * What the commits up to `sha` would give away: a secret anywhere, and to a member where the work comes from. Every commit counts, also one that a
		 * later one undoes: its history is pushed too. What came in with a merge of the base is there already.
		 */
		async crossings(ws: Workspace, name: RepoName, sha: Sha): Promise<string[]> {
			await have(ws, name, sha);
			const { clone, base, wall } = siteOf(ws, name);
			const tokens = await own();
			const range = [`origin/${base}..${sha}`, "--"];
			const quoted = ["-c", "core.quotePath=false"];
			const diff = ["--unified=0", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"];
			/** Each problem, and the commits it is in. */
			const found = new Map<string, Set<string>>();
			const add = (problem: string, commit: string): void => void found.set(problem, (found.get(problem) ?? new Set()).add(commit));

			for (const entry of (await git(clone, "log", "--format=%h %B%x00", ...range)).split("\0")) {
				const [, commit = "", text = ""] = /^\s*(\S+) ([\s\S]*)$/.exec(entry) ?? [];
				for (const problem of wall ? textCrossings(text, wall) : []) add(`the commit message ${problem}`, commit);
				for (const kind of secretsIn(text, tokens)) add(`the commit message holds ${kind}`, commit);
			}
			const read = (patch: string, commit: string, report: typeof add): void => {
				let file = "";
				let inHunk = false;
				let added: string[] = [];
				// Over several lines at once: a key is one.
				const search = (): void => {
					for (const kind of secretsIn(added.join("\n"), tokens)) report(`${file} holds ${kind}`, commit);
					added = [];
				};
				for (const line of patch.split("\n")) {
					if (line.startsWith("diff --git ")) {
						search();
						file = /^diff --git a\/(.*) b\/\1$/.exec(line)?.[1] ?? line.slice("diff --git ".length);
						inHunk = false;
						if (!wall) continue;
						if (isOurs(file)) report(`${file} is there, and \`.agents/\` stays in the home`, commit);
						for (const problem of codeCrossings(file, wall)) report(`the file name ${file} ${problem}`, commit);
					} else if (line.startsWith("@@")) inHunk = true;
					else if (inHunk && line.startsWith("+")) {
						added.push(line.slice(1));
						for (const problem of wall ? codeCrossings(line, wall) : []) report(`a line in ${file} ${problem}`, commit);
					}
				}
				search();
			};
			for (const entry of (await git(clone, ...quoted, "log", "--patch", "--format=%x00%h", ...diff, ...range)).split("\0")) read(entry, entry.split("\n")[0] as string, add);
			// The log shows no patch for a merge. What was settled in one is in the change as a whole.
			read(await git(clone, ...quoted, "diff", ...diff, `origin/${base}...${sha}`, "--"), "a merge", (problem, commit) => found.has(problem) || add(problem, commit));
			return [...found].map(([problem, commits]) => `${problem} (${[...commits].join(", ")})`);
		},

		/** Pushes exactly this commit to the story branch, never by force. */
		async push(ws: Workspace, name: RepoName, sha: Sha): Promise<void> {
			const problems = await this.crossings(ws, name, sha);
			if (problems.length > 0) throw new Error(`not pushed to ${name}, because of what it would give away: ${problems.join("; ")}`);
			await git.remote(siteOf(ws, name).clone, "push", "origin", `${sha}:refs/heads/${ws.branch}`);
		},

		/** Deletes a branch on origin, unless it has moved on from `sha` or is gone already. */
		async deleteRemote(clone: string, branch: string, sha: Sha): Promise<void> {
			const ref = `refs/heads/${branch}`;
			const there = (await git.remote(clone, "ls-remote", "origin", ref)).split(/\s/)[0];
			if (there === sha) await git.remote(clone, "push", `--force-with-lease=${ref}:${sha}`, "origin", `:${ref}`);
		},

		/** Removes the story's clones. Their commits are in the repos' own by then. */
		async release(ws: Workspace): Promise<void> {
			for (const site of ws.sites) {
				const path = pathOf(ws, site.name);
				await collectAny(ws, site.name);
				for (const at of [path, `${path}.new`]) rmSync(at, { recursive: true, force: true });
				// Of a story that had worktrees.
				await git(site.clone, "worktree", "prune");
			}
			for (const at of [agentHome(ws.dir), hostHome(ws).home]) rmSync(at, { recursive: true, force: true });
			if (existsSync(ws.dir) && readdirSync(ws.dir).length === 0) rmdirSync(ws.dir);
		},
	};
}
