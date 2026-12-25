import type { Git } from "../git/git.ts";

/** The MVP uses the same ref, so the two never work on one issue. */
const refOf = (issue: number): string => `refs/flywheel/locks/${issue}`;
/** Git knows the empty tree without it being stored. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const IDENTITY = ["-c", "user.name=flywheel", "-c", "user.email=flywheel@localhost"];

/**
 * One machine per issue: a ref on the home's origin that can only be created, never moved. `me` names
 * this machine and is the message of the commit the ref points at.
 */
export function issueLocks(git: Git, me: string) {
	async function holder(clone: string, issue: number): Promise<{ readonly name: string; readonly sha: string } | null> {
		const sha = (await git.remote(clone, "ls-remote", "origin", refOf(issue))).split(/\s/)[0];
		if (!sha) return null;
		await git.remote(clone, "fetch", "--quiet", "origin", refOf(issue));
		return { name: await git(clone, "log", "-1", "--format=%B", sha), sha };
	}

	return {
		/** True when this machine holds the issue, from now or from before. */
		async take(clone: string, issue: number): Promise<boolean> {
			const held = await holder(clone, issue);
			if (held) return held.name === me;
			const sha = await git(clone, ...IDENTITY, "commit-tree", EMPTY_TREE, "-m", me);
			try {
				await git.remote(clone, "push", "--quiet", `--force-with-lease=${refOf(issue)}:`, "origin", `${sha}:${refOf(issue)}`);
				return true;
			} catch (error) {
				// Refused because someone was faster, or done although the answer was lost.
				const now = await holder(clone, issue);
				if (now) return now.name === me;
				throw error;
			}
		},

		async release(clone: string, issue: number): Promise<void> {
			const held = await holder(clone, issue);
			if (held?.name === me) await git.remote(clone, "push", "--quiet", `--force-with-lease=${refOf(issue)}:${held.sha}`, "origin", `:${refOf(issue)}`);
		},
	};
}
