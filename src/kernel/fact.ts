/** The vocabulary of the kernel. Data only: everything here is written to the journal as JSON. */

export type Millis = number;
export type StoryId = string;
export type RepoName = string;
export type RunId = string;
export type Sha = string;

/**
 * One repo's part in a story. A single repo is a story whose only repo is its home; a hub lists its
 * members too. No code may ask which of the two it is: the difference is only in this data.
 */
export interface RepoPlan {
	readonly name: RepoName;
	/** `reads`: a reference. Never branched, pushed or proposed. */
	readonly access: "changes" | "reads";
	/** Its PR is marked ready only once these repos' PRs have merged. */
	readonly after: readonly RepoName[];
	/** Whether green CI is needed before its PR is marked ready. */
	readonly ci: boolean;
}

export interface Limits {
	readonly retries: number;
	readonly continues: number;
	readonly reviewRounds: number;
	readonly sameFindingRounds: number;
	/** How long CI may stay unfinished on a pushed head. */
	readonly ciMinutes: number;
	/** How long a pushed head may show no CI at all, or not show up on its PR. */
	readonly silentMinutes: number;
}

/**
 * The exact state of the work, across every repo the story changes. `heads` is what gets pushed.
 * `content` is a digest that leaves out Flywheel's own files, so a committed handoff or review round
 * does not void an approval.
 */
export interface Revision {
	readonly heads: Readonly<Record<RepoName, Sha>>;
	readonly content: string;
}

export type Role = "builder" | "reviewer";

export type Blocker = "conflict" | "behind" | "checks";

export interface Repair {
	readonly repo: RepoName;
	readonly blocker: Blocker;
	readonly failing: readonly string[];
}

/** Why a run exists. The briefing is written from this. */
export type Cause =
	| { readonly why: "first" }
	| { readonly why: "continue" }
	/** `slices`: of the plan, before anything is built. */
	| { readonly why: "review"; readonly slices?: true }
	/** The slices are approved: build them. */
	| { readonly why: "slices" }
	| { readonly why: "findings"; readonly ids: readonly string[]; readonly slices?: true }
	| { readonly why: "repair"; readonly repairs: readonly Repair[] }
	| { readonly why: "resumed" }
	/** The dev went on with another spec than the one that was built. */
	| { readonly why: "respec" }
	/** Someone pushed to the PR, and the dev said to go on: their commits are part of the work now. */
	| { readonly why: "pushed"; readonly repos: readonly RepoName[] }
	/** The dev asked for changes, on the PR or the issue. */
	| { readonly why: "wish"; readonly ids: readonly string[] };

export interface Finding {
	/** Stable across rounds. */
	readonly id: string;
	readonly blocking: boolean;
}

/** `sliced`: nothing is built; the spec is cut into slices that wait for a review. */
export type Outcome = "ready" | "ready-fast" | "sliced" | "continue" | "blocked" | "too-big" | "nothing-to-do";

export type RunEnd =
	| { readonly how: "finished"; readonly outcome: Outcome; readonly summary: string; readonly revision: Revision }
	/** `open` is every finding still open after this round, old and new. */
	| { readonly how: "reviewed"; readonly open: readonly Finding[]; readonly revision: Revision }
	| { readonly how: "asked"; readonly question: string }
	/** Died, passed its deadline, went silent, or was ended because the dev said so. `early`: it died before it used a tool. `silent`: it stopped by itself, in good order, and did not say how it went. */
	| { readonly how: "lost"; readonly why: string; readonly early?: true; readonly silent?: true };

export interface Pr {
	readonly number: number;
	readonly url: string;
}

/** What was asked for. The kernel carries it for the others and decides nothing by it. */
export interface Work {
	readonly issue: { readonly repo: string; readonly number: number; readonly url: string };
	readonly title: string;
	readonly branch: string;
	readonly spec: {
		/** In the home. */
		readonly dir: string;
		readonly branch: string;
		/** The spec as it was checked. Every run gets this one, also when the branch moves on. */
		readonly sha: Sha;
		readonly stories: readonly { readonly number: number; readonly text: string }[];
		/** In which people merge the PRs, when it matters. */
		readonly order?: readonly RepoName[];
	};
	/** Spaces out the ports of stories that are open at the same time. */
	readonly slot: number;
}

/** What a repo's forge says about the story's PR. */
export type RepoState =
	| { readonly is: "unreachable"; readonly cause: string }
	| {
			readonly is: "open";
			readonly head: Sha;
			readonly merge: "clean" | "conflict" | "behind" | "unknown";
			readonly ci: "none" | "pending" | "green" | "red";
			readonly failing: readonly string[];
	  }
	| { readonly is: "merged" }
	| { readonly is: "closed" };

export type Note = "handoff" | "question" | "review" | "stop";

/**
 * One operation on the outside world. `key` names the result it wants, and carrying it out twice must
 * leave the world as carrying it out once does.
 */
export type Effect = { readonly key: string } & (
	| {
			readonly do: "run";
			readonly run: RunId;
			readonly role: Role;
			readonly cause: Cause;
			/** Paid from the retry budget. */
			readonly retry: boolean;
			/** The run whose session this one carries on, after an answer. */
			readonly resumes: RunId | null;
	  }
	/** `about` is a run id, or the stop's number. */
	| { readonly do: "say"; readonly note: Note; readonly about: string }
	| { readonly do: "push"; readonly repo: RepoName; readonly sha: Sha }
	/** Make sure a PR for this head exists: opened as a draft, or its body brought up to date. */
	| { readonly do: "propose"; readonly repo: RepoName; readonly sha: Sha }
	/** Final body, and ready for a person to review. */
	| { readonly do: "ready"; readonly repo: RepoName; readonly sha: Sha }
	/** `workspace`: worktrees and slot. `story`: those, the issue and its lock and label, and the branches that were merged. */
	| { readonly do: "release"; readonly scope: "workspace" | "story" }
);

/** Facts that come from looking at the world. */
export type Observation =
	| { readonly type: "ended"; readonly run: RunId; readonly end: RunEnd }
	/** `from`: the comments it was taken from, so that none of them counts as a wish as well. */
	| { readonly type: "answered"; readonly run: RunId; readonly text: string; readonly from?: readonly string[] }
	/** A change the dev asked for in a comment or a review. `from` names it for good. */
	| { readonly type: "wished"; readonly from: string; readonly text: string }
	| { readonly type: "seen"; readonly repo: RepoName; readonly state: RepoState };

export type Fact =
	| {
			readonly type: "opened";
			readonly story: StoryId;
			/** The repo that holds the issue. Its PR ends the story. */
			readonly home: RepoName;
			readonly repos: readonly RepoPlan[];
			readonly limits: Limits;
			readonly work?: Work;
	  }
	| { readonly type: "intended"; readonly effect: Effect }
	| { readonly type: "done"; readonly key: string; readonly pr?: Pr }
	| { readonly type: "failed"; readonly key: string; readonly kind: "unreachable" | "refused"; readonly error: string }
	| Observation
	/** `by`: the dev did, so that an agent may still be at work. */
	| { readonly type: "stopped"; readonly reason: string; readonly by?: "dev" }
	/** The dev's machine has told them that the story waits for them. `about` names what for. */
	| { readonly type: "told"; readonly about: string }
	/** The dev asked to go on. Budgets start again. `work` is there when the spec has changed, `repos` as the configs have them now. */
	| { readonly type: "resumed"; readonly limits?: Limits; readonly work?: Work; readonly repos?: readonly RepoPlan[] };

export type Recorded = Fact & { readonly at: Millis };
