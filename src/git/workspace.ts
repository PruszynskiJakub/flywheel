import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RepoName, Revision, Sha } from "../kernel/fact.ts";
import type { Git } from "./git.ts";

/** Where one repo of a story lives. */
export interface Site {
	readonly name: RepoName;
	/** A clone with an `origin`. The story gets a worktree of it; the clone's own checkout is not touched. */
	readonly clone: string;
	/** The branch its PR targets. */
	readonly base: string;
	/** False for a reference, and for a repo whose PR has merged. */
	readonly writable: boolean;
	/** Files only code writes (handoffs.md, review.md). A revision's content leaves them out. */
	readonly own: readonly string[];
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

/** Every operation is safe to repeat, and none of them drops a commit. */
export function workspaces(git: Git) {
	const lines = (text: string): string[] => (text === "" ? [] : text.split("\n"));
	const exists = (cwd: string, ref: string): Promise<boolean> => git.ask(cwd, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
	const isAncestor = (cwd: string, old: string, young: string): Promise<boolean> => git.ask(cwd, "merge-base", "--is-ancestor", old, young);

	async function dropWorktree(clone: string, path: string): Promise<void> {
		rmSync(path, { recursive: true, force: true });
		await git(clone, "worktree", "prune");
	}

	/** Points the clone's story branch at the furthest work known: here, on origin, or a fresh start from the base. */
	async function placeBranch(site: Site, branch: string): Promise<void> {
		const { clone, base } = site;
		const remote = `origin/${branch}`;
		const [here, there] = [await exists(clone, `refs/heads/${branch}`), await exists(clone, `refs/remotes/${remote}`)];
		if (!here) await git(clone, "branch", "--no-track", branch, there ? remote : `origin/${base}`);
		else if (there && !(await isAncestor(clone, remote, branch))) {
			if (!(await isAncestor(clone, branch, remote))) throw new Error(`${site.name}: ${branch} and ${remote} have gone different ways`);
			await git(clone, "branch", "--force", "--no-track", branch, remote);
		}
	}

	async function checkOut(ws: Workspace, site: Site): Promise<void> {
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
			await placeBranch(site, ws.branch);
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

	return {
		/** Fetches every repo and checks each out: writable ones on the story branch, the others at their base. */
		async prepare(ws: Workspace): Promise<void> {
			for (const site of ws.sites) {
				await git.remote(site.clone, "fetch", "origin", "--prune");
				await checkOut(ws, site);
			}
		},

		/**
		 * Merges the base, as last fetched, into the story branch. Returns the files left in conflict, with
		 * the merge open for the builder to finish. A merge that is already open is left as it is.
		 */
		async mergeBase(ws: Workspace, name: RepoName): Promise<string[]> {
			const path = pathOf(ws, name);
			const base = `origin/${siteOf(ws, name).base}`;
			if ((await exists(path, "MERGE_HEAD")) || (await isAncestor(path, base, "HEAD"))) return unmerged(path);
			try {
				await git(path, "merge", "--no-edit", base);
				return [];
			} catch (error) {
				const conflicts = await unmerged(path);
				if (conflicts.length === 0) throw error;
				return conflicts;
			}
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

		/** Pushes exactly this commit to the story branch, never by force. */
		async push(ws: Workspace, name: RepoName, sha: Sha): Promise<void> {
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
