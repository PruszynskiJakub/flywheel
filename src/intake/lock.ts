import type { Millis } from "../kernel/fact.ts";
import type { Git } from "../git/git.ts";

const PREFIX = "refs/flywheel/locks/";
/** The MVP uses the same ref, so the two never work on one issue. */
const refOf = (issue: number): string => `${PREFIX}${issue}`;
/** Git knows the empty tree without it being stored. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const IDENTITY = ["-c", "user.name=flywheel", "-c", "user.email=flywheel@localhost"];

/**
 * One machine per issue: a ref on the home's origin that can only be created, never moved. `me` names
 * this machine and is the message of the commit the ref points at.
 */
export function issueLocks(git: Git, me: string) {
	async function holder(clone: string, issue: number): Promise<{ readonly name: string; readonly sha: string; readonly at: Millis } | null> {
		const sha = (await git.remote(clone, "ls-remote", "origin", refOf(issue))).split(/\s/)[0];
		if (!sha) return null;
		await git.remote(clone, "fetch", "--quiet", "origin", refOf(issue));
		const [at = "", ...name] = (await git(clone, "log", "-1", "--format=%ct%n%B", sha)).split("\n");
		return { name: name.join("\n").trim(), sha, at: Number(at) * 1000 };
	}

	const remove = (clone: string, issue: number, sha: string): Promise<string> => git.remote(clone, "push", "--quiet", `--force-with-lease=${refOf(issue)}:${sha}`, "origin", `:${refOf(issue)}`);

	return {
		/** Every issue that some machine holds. */
		async held(clone: string): Promise<{ readonly issue: number; readonly mine: boolean; readonly at: Millis }[]> {
			const refs = (await git.remote(clone, "ls-remote", "origin", `${PREFIX}*`)).split("\n").flatMap((line) => /\/(\d+)$/.exec(line)?.[1] ?? []);
			const all = await Promise.all(refs.map(async (n) => ({ issue: Number(n), held: await holder(clone, Number(n)) })));
			return all.flatMap(({ issue, held }) => (held ? [{ issue, mine: held.name === me, at: held.at }] : [])).sort((a, b) => a.issue - b.issue);
		},

		/** Takes the issue from whoever holds it: for a machine that is gone. Null when nobody does. */
		async breakOpen(clone: string, issue: number): Promise<{ readonly mine: boolean; readonly at: Millis } | null> {
			const held = await holder(clone, issue);
			if (!held) return null;
			await remove(clone, issue, held.sha);
			return { mine: held.name === me, at: held.at };
		},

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
			if (held?.name === me) await remove(clone, issue, held.sha);
		},
	};
}
