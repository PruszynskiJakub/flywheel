import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RepoName, Revision, Sha } from "../kernel/fact.ts";
import { codeCrossings, isOurs, textCrossings, type Wall } from "../wall.ts";
import { secretsIn } from "../secrets.ts";
import type { Git } from "./git.ts";

/** Where one repo of a story lives. */
export interface Site {
	readonly name: RepoName;
	/** A clone with an `origin`. The story gets a worktree of it; the clone's own checkout is not touched. */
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

/** A story's folder: one worktree per repo, `<dir>/<name>`. */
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

/** Every operation is safe to repeat, and none of them drops a commit. `own`: tokens of this machine, which no push may hold. */
export function workspaces(git: Git, own: () => Promise<readonly string[]> = async () => []) {
	const lines = (text: string): string[] => (text === "" ? [] : text.split("\n"));
	const exists = (cwd: string, ref: string): Promise<boolean> => git.ask(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
	const isAncestor = (cwd: string, old: string, young: string): Promise<boolean> => git.ask(cwd, "merge-base", "--is-ancestor", old, young);

	/** Cloned next door and then moved, so a clone that is there is a whole one. The dev commits as in the home. */
	async function haveClone({ clone, origin, name }: Site, ws: Workspace): Promise<void> {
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

	async function dropWorktree(clone: string, path: string): Promise<void> {
		rmSync(path, { recursive: true, force: true });
		await git(clone, "worktree", "prune");
	}

	/** Points the clone's story branch at the furthest work known: here, on origin, or a fresh start from the base. */
	async function placeBranch(site: Site, branch: string, takesTheirs: boolean): Promise<void> {
		const { clone, base } = site;
		const remote = `origin/${branch}`;
		const [here, there] = [await exists(clone, `refs/heads/${branch}`), await exists(clone, `refs/remotes/${remote}`)];
		if (!here) await git(clone, "branch", "--no-track", branch, there ? remote : `origin/${base}`);
		else if (there && !(await isAncestor(clone, remote, branch))) {
			// Left for `mergeTheirs`, which tells what came in.
			if (takesTheirs) return;
			if (!(await isAncestor(clone, branch, remote))) throw new Error(`${site.name}: ${branch} and ${remote} have gone different ways`);
			await git(clone, "branch", "--force", "--no-track", branch, remote);
		}
	}

	async function checkOut(ws: Workspace, site: Site, takesTheirs: boolean): Promise<void> {
		const path = pathOf(ws, site.name);
		if (site.writable && existsSync(path)) {
			// The worktree carries the story's work, committed or not. Leave it as it is.
			const on = await git(path, "branch", "--show-current");
			if (on === ws.branch) return;
			throw new Error(`${path} is on ${on || "no branch (a rebase left open?)"}, not on ${ws.branch}; it may hold work, so it is not touched`);
		}
		await dropWorktree(site.clone, path);

		// Checked out next door and then moved, so a folder at `path` is always a complete one.
		const fresh = `${path}.new`;
		await dropWorktree(site.clone, fresh);
		mkdirSync(ws.dir, { recursive: true });
		if (site.writable) {
			await placeBranch(site, ws.branch, takesTheirs);
			await git(site.clone, "worktree", "add", fresh, ws.branch);
		} else await git(site.clone, "worktree", "add", "--detach", fresh, `origin/${site.base}`);
		await git(site.clone, "worktree", "move", fresh, path);
	}

	/** An agent may have switched. What is committed elsewhere would never reach the PR. */
	async function onStoryBranch(ws: Workspace, name: RepoName): Promise<void> {
		const on = await git(pathOf(ws, name), "branch", "--show-current");
		if (on !== ws.branch) throw new Error(`${name} is on ${on || "no branch"}, not on ${ws.branch}`);
	}

	const unmerged = async (path: string): Promise<string[]> => lines(await git(path, "diff", "--name-only", "--diff-filter=U"));

	/** Merges a ref into the story branch. Returns the files left in conflict, with the merge open for the builder to finish. */
	async function merge(path: string, ref: string): Promise<string[]> {
		if ((await exists(path, "MERGE_HEAD")) || (await isAncestor(path, ref, "HEAD"))) return unmerged(path);
		try {
			await git(path, "merge", "--no-edit", ref);
			return [];
		} catch (error) {
			const conflicts = await unmerged(path);
			if (conflicts.length === 0) throw error;
			return conflicts;
		}
	}

	return {
		/**
		 * Fetches every repo and checks each out: writable ones on the story branch, the others at their base.
		 * `takesTheirs`: `mergeTheirs` comes next, so a branch that others pushed to is no trouble.
		 */
		async prepare(ws: Workspace, takesTheirs = false): Promise<void> {
			for (const site of ws.sites) {
				await haveClone(site, ws);
				await git.remote(site.clone, "fetch", "origin", "--prune");
				await checkOut(ws, site, takesTheirs);
			}
		},

		/**
		 * Merges the base, as last fetched, into the story branch. Returns the files left in conflict, with
		 * the merge open for the builder to finish. A merge that is already open is left as it is.
		 */
		async mergeBase(ws: Workspace, name: RepoName): Promise<string[]> {
			return merge(pathOf(ws, name), `origin/${siteOf(ws, name).base}`);
		},

		/** Takes in what others pushed to the story branch, in the same way. Null when they pushed nothing. */
		async mergeTheirs(ws: Workspace, name: RepoName): Promise<string[] | null> {
			const [path, theirs] = [pathOf(ws, name), `origin/${ws.branch}`];
			return !(await exists(path, `refs/remotes/${theirs}`)) || (await isAncestor(path, theirs, "HEAD")) ? null : merge(path, theirs);
		},

		/** Changed, untracked and unmerged files in the writable repos, as `<repo>/<path>`. */
		async unclean(ws: Workspace): Promise<string[]> {
			const out: string[] = [];
			for (const { name } of ws.sites.filter((site) => site.writable)) {
				const path = pathOf(ws, name);
				const files = lines(await git(path, "status", "--porcelain", "--untracked-files=all")).map((line) => `${name}/${line.slice(3)}`);
				out.push(...files);
				if (files.length === 0 && (await exists(path, "MERGE_HEAD"))) out.push(`${name}/ (a merge that is not committed)`);
			}
			return out;
		},

		/** The commit each writable repo is at. */
		async heads(ws: Workspace): Promise<Record<RepoName, Sha>> {
			const out: Record<RepoName, Sha> = {};
			for (const { name } of ws.sites.filter((site) => site.writable)) out[name] = await git(pathOf(ws, name), "rev-parse", "HEAD");
			return out;
		},

		/** The revision the writable repos are at. Refused while anything is not committed: proof would be about something else. */
		async revision(ws: Workspace): Promise<Revision> {
			const dirty = await this.unclean(ws);
			if (dirty.length > 0) throw new Error(`not committed: ${dirty.join(", ")}`);
			const heads = await this.heads(ws);
			const content = createHash("sha256");
			for (const site of ws.sites.filter((s) => s.writable).sort((a, b) => (a.name < b.name ? -1 : 1))) {
				const path = pathOf(ws, site.name);
				await onStoryBranch(ws, site.name);
				// Each entry is "<mode> <type> <object>\t<path>": what is in the tree, not how it got there.
				const tree = (await git(path, "ls-tree", "-r", "-z", "--full-tree", "HEAD")).split("\0");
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
			for (const [file, text] of Object.entries(files)) {
				const at = join(path, file);
				mkdirSync(dirname(at), { recursive: true });
				if (!existsSync(at) || readFileSync(at, "utf8") !== text) writeFileSync(at, text);
			}
			await git(path, "add", "--", ...names);
			if (await git.ask(path, "diff", "--cached", "--quiet", "HEAD", "--", ...names)) return;
			await git(path, "commit", "--message", message, "--", ...names);
		},

		/** Brings a folder's files, as they are at `sha`, onto the story branch. Files the branch has besides them stay. */
		async carry(ws: Workspace, name: RepoName, sha: Sha, folder: string, message: string): Promise<void> {
			await onStoryBranch(ws, name);
			const path = pathOf(ws, name);
			const files = lines(await git(path, "ls-tree", "-r", "--name-only", "--full-tree", sha, `${folder}/`));
			if (files.length === 0) throw new Error(`${folder} is not in ${sha}`);
			if (await git.ask(path, "diff", "--quiet", sha, "HEAD", "--", ...files)) return;
			await git(path, "checkout", sha, "--", ...files);
			await git(path, "commit", "--message", message, "--", ...files);
		},

		/** A committed file. Read from the clone, so it is there after the worktrees are gone. */
		fileAt: (ws: Workspace, name: RepoName, sha: Sha, file: string): Promise<string> => git(siteOf(ws, name).clone, "show", `${sha}:${file}`),

		/** Whether the story branch has any commit of its own. */
		hasWork: async (ws: Workspace, name: RepoName): Promise<boolean> => (await git(pathOf(ws, name), "rev-list", "--count", `origin/${siteOf(ws, name).base}..HEAD`)) !== "0",

		/**
		 * Files the story changed, as they are now, that are not as the base has them either. Compared with where the
		 * branch began and with where the base is now, so that a merge of the base, or going back to it, is no change.
		 */
		async changed(ws: Workspace, name: RepoName): Promise<string[]> {
			const base = `origin/${siteOf(ws, name).base}`;
			const names = async (range: string[]): Promise<string[]> => (await git(pathOf(ws, name), "diff", "--name-only", "--no-renames", "-z", ...range, "--")).split("\0").filter(Boolean);
			const now = new Set(await names([base, "HEAD"]));
			return (await names([`${base}...HEAD`])).filter((file) => now.has(file));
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

		/** Removes the worktrees. The branches stay in the clones, so every commit is still there. */
		async release(ws: Workspace): Promise<void> {
			for (const site of ws.sites) {
				for (const path of [pathOf(ws, site.name), `${pathOf(ws, site.name)}.new`]) await dropWorktree(site.clone, path);
			}
			if (existsSync(ws.dir) && readdirSync(ws.dir).length === 0) rmdirSync(ws.dir);
		},
	};
}
