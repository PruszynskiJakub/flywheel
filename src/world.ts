import { prFile } from "./agent/finish.ts";
import type { github } from "./forge/github.ts";
import { type Failure, isMarked, type Pulls, type Target } from "./forge/pulls.ts";
import type { Remark } from "./run/briefing.ts";
import { homeBody, issueText, lastRound, memberBody, questionText, type Sibling, splitTitle, stopText } from "./forge/text.ts";
import type { workspaces } from "./git/workspace.ts";
import { withoutSecrets } from "./secrets.ts";
import type { Effect, Observation, Pr, RepoName, Sha, StoryId } from "./kernel/fact.ts";
import { isMerged, pushedTo, type Story } from "./kernel/story.ts";
import { oneByOne, type World } from "./kernel/tick.ts";
import type { issueLocks } from "./intake/lock.ts";
import type { IssueRef } from "./run/context.ts";
import type { Assignment, runs } from "./run/runs.ts";

export interface WorldDeps {
	readonly assignment: (story: StoryId) => Assignment;
	readonly runs: ReturnType<typeof runs>;
	readonly w: ReturnType<typeof workspaces>;
	/** Where the issues are. */
	readonly forge: ReturnType<typeof github>;
	/** Where a repo's PRs are. */
	readonly pullsAt: (repo: Pick<Target, "gitlab">) => Pulls;
	readonly locks: ReturnType<typeof issueLocks>;
	/** Tokens of this machine, which must not end up in a comment. */
	readonly own?: () => Promise<readonly string[]>;
	readonly log?: (line: string) => void;
}

const PREFIX = "<!-- flywheel:";
/** Hidden in a comment. Flywheel posts as the dev, so only this tells the two apart. An issue may be opened twice as a story. */
const markOf = (story: Story, key: string): string => `${PREFIX}${key}@${story.openedAt} -->`;

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The real world: agents, git and the forges. */
export function world({ assignment, runs, w, forge, pullsAt, locks, own = async () => [], log = () => {} }: WorldDeps): World {
	/** Stories are looked at side by side. What works on this machine's clones and agents is done one at a time all the same. */
	const here = oneByOne();
	const targetOf = (story: Story, repo: RepoName): Target => {
		const found = assignment(story.id).repos.find((r) => r.name === repo);
		if (!found) throw new Error(`${story.id} has no repo ${repo}`);
		return { slug: found.slug, gitlab: found.gitlab, wall: found.wall };
	};
	const siblingOf = (story: Story, repo: RepoName): Sibling => ({ slug: targetOf(story, repo).slug, url: story.prs.get(repo)?.url ?? null, merged: isMerged(story, repo) });
	const fileAt = async (story: Story, sha: Sha, file: string): Promise<string> => w.fileAt(runs.workspace(story), story.home, sha, file);

	/** What the dev wrote under the open question. */
	async function answer(story: Story): Promise<Observation[]> {
		const { issue } = assignment(story.id);
		const run = story.runs.find((r) => r.end?.how === "asked" && r.answer === null);
		const key = `say:question:${run?.id}`;
		if (!issue || !run || !story.done.has(key)) return [];
		const comments = await forge.comments(issue.repo, issue.number);
		const asked = comments.findIndex((comment) => comment.body.includes(markOf(story, key)));
		const replies = comments.slice(asked + 1).filter((comment) => comment.trusted && !comment.body.includes(PREFIX) && comment.body.trim() !== "");
		if (asked < 0 || replies.length === 0) return [];
		return [{ type: "answered", run: run.id, text: replies.map((reply) => reply.body.trim()).join("\n\n"), from: replies.map((reply) => `issue/comment:${reply.id}`) }];
	}

	/** Changes the dev asked for, on the issue and on every PR that is still open. */
	async function wishes(story: Story): Promise<Observation[]> {
		const { issue } = assignment(story.id);
		// While a question is open, what is written on the issue is its answer.
		const asks = story.runs.some((run) => run.end?.how === "asked" && run.answer === null);
		const places = [
			...(issue && !asks ? [{ at: "issue", read: () => forge.asked(issue.repo, issue.number, story.openedAt) }] : []),
			...[...story.prs].filter(([repo]) => !isMerged(story, repo)).map(([repo, pr]) => ({ at: repo, read: () => pullsAt(targetOf(story, repo)).asked(targetOf(story, repo).slug, pr.number) })),
		];
		const found = await Promise.all(
			places.map(async ({ at, read }) => {
				try {
					return (await read()).map(({ id, text }): Observation => ({ type: "wished", from: `${at}/${id}`, text: at === "issue" || story.repos.length === 1 ? text : `(on the ${at} PR) ${text}` }));
				} catch (error) {
					// It is asked again on the next pass, and holds up nothing meanwhile.
					log(`${story.id}: could not read what was asked for: ${message(error).replace(/\S+:\d+->/g, "")}`);
					return [];
				}
			}),
		);
		return found.flat();
	}

	/** Comments that a run in this role has not seen: not an answer, not a wish, and otherwise nobody would hear of them. */
	async function remarks(story: Story, { run, role }: Extract<Effect, { do: "run" }>): Promise<Remark[]> {
		const { issue } = assignment(story.id);
		const earlier = story.runs.filter(({ id }) => id !== run);
		// The first run reads the issue as it is.
		if (!issue || earlier.length === 0) return [];
		const since = earlier.findLast((r) => r.role === role && !(r.end?.how === "lost" && r.end.early))?.startedAt ?? story.openedAt;
		const pr = story.prs.get(story.home);
		try {
			const said = await Promise.all([issue.number, ...(pr ? [pr.number] : [])].map((number) => forge.comments(issue.repo, number)));
			return said
				.flat()
				.filter(({ id, body, at, trusted }) => trusted && at >= since && body.trim() !== "" && !body.includes(PREFIX) && !isMarked(body) && !story.heard.has(`issue/comment:${id}`))
				.sort((a, b) => a.at - b.at)
				.map(({ by, url, body }) => ({ by, url, text: body.trim() }));
		} catch (error) {
			log(`${story.id}: ${run} starts without the new comments: ${message(error)}`);
			return [];
		}
	}

	/** The issue as it is now. The spec is the scope, so a run can start without it. */
	async function issueNow(story: Story): Promise<string | null> {
		const { issue } = assignment(story.id);
		if (!issue) return null;
		try {
			const [found, comments] = await Promise.all([forge.issue(issue.repo, issue.number), forge.comments(issue.repo, issue.number)]);
			return found && issueText(found, comments.filter(({ body }) => !body.includes(PREFIX)));
		} catch (error) {
			log(`${story.id}: a run starts without the issue: ${message(error)}`);
			return null;
		}
	}

	/** What the failed CI checks printed. An agent can start without it, so no trouble with it holds a run up. */
	async function failures(story: Story, { run, cause, resumes }: Extract<Effect, { do: "run" }>): Promise<Record<RepoName, readonly Failure[]>> {
		if (cause.why !== "repair" || resumes !== null) return {};
		const found = await Promise.all(
			cause.repairs.map(async ({ repo, failing }): Promise<readonly [RepoName, readonly Failure[]]> => {
				const pr = story.prs.get(repo);
				if (failing.length === 0 || !pr) return [repo, []];
				try {
					const target = targetOf(story, repo);
					const known = await own();
					return [repo, (await pullsAt(target).failures(target.slug, pr.number)).map((failure) => ({ ...failure, log: withoutSecrets(failure.log, known) }))];
				} catch (error) {
					log(`${story.id}: ${run} starts without the CI logs of ${repo}: ${message(error)}`);
					return [repo, []];
				}
			}),
		);
		return Object.fromEntries(found);
	}

	/** The dev closed the issue: the way to say that the work is not wanted any more. */
	const isDropped = async (story: Story): Promise<boolean> => {
		const { issue } = assignment(story.id);
		if (!issue) return false;
		try {
			return (await forge.issue(issue.repo, issue.number))?.open === false;
		} catch {
			return false;
		}
	};

	/** Trouble with one forge is something seen, so it holds up nothing else. Its own port, another each time, would make it news each time. */
	const look = async (story: Story, repo: RepoName, pr: Pr): Promise<Observation> => {
		try {
			const target = targetOf(story, repo);
			return { type: "seen", repo, state: await pullsAt(target).look(target.slug, pr.number) };
		} catch (error) {
			return { type: "seen", repo, state: { is: "unreachable", cause: message(error).replace(/\S+:\d+->/g, "") } };
		}
	};

	async function noteText(story: Story, { note, about }: Extract<Effect, { do: "say" }>, issue: IssueRef): Promise<string> {
		const a = assignment(story.id);
		if (note === "stop") return stopText(story.stop?.reason ?? "", a.branch, issue);
		const end = story.runs.find((run) => run.id === about)?.end;
		if (end?.how === "asked") return questionText(end.question);
		if (end?.how !== "finished" && end?.how !== "reviewed") throw new Error(`run ${about} has nothing to tell`);
		const head = end.revision.heads[story.home];
		if (head === undefined) throw new Error(`run ${about} has no head for ${story.home}`);
		const text = await fileAt(story, head, `${a.specDir}/${note === "review" ? "review.md" : "handoffs.md"}`);
		return note === "review" ? lastRound(text) : text;
	}

	/** The title and body of a repo's PR. The texts for every repo are in the home, at the head that was pushed there. */
	async function prText(story: Story, repo: RepoName, sha: Sha, waiting: boolean): Promise<{ readonly title: string; readonly body: string }> {
		const a = assignment(story.id);
		const end = story.runs.findLast((run) => run.end?.how === "finished" || run.end?.how === "reviewed")?.end;
		const homeHead = end?.how === "finished" || end?.how === "reviewed" ? end.revision.heads[story.home] : undefined;
		if (homeHead === undefined) throw new Error("no run has handed over any work");
		const text = await fileAt(story, homeHead, prFile(a, repo));
		if (repo !== story.home) {
			const { title, rest } = splitTitle(text);
			const others = story.repos.filter((plan) => plan.access === "changes" && plan.name !== repo && plan.name !== story.home);
			return { title: title ?? a.title, body: memberBody(rest, others.map(({ name }) => siblingOf(story, name)), a.order.map((name) => targetOf(story, name).slug)) };
		}
		const { book, open } = runs.record(story);
		const plan = story.repos.find(({ name }) => name === repo);
		const needsCi = plan?.ci ?? true;
		const body = homeBody({
			repo: targetOf(story, repo).slug,
			issue: a.issue,
			sha,
			specDir: a.specDir,
			text,
			stories: a.stories,
			book,
			open: open.filter((finding) => !finding.blocking),
			rounds: story.runs.filter((run) => run.end?.how === "reviewed" && !(run.cause.why === "review" && run.cause.slices)).length,
			first: (plan?.after ?? []).map((name) => siblingOf(story, name)),
			ordered: a.order.length > 1,
			ci: !needsCi ? "not needed" : waiting ? "waiting" : "green",
		});
		return { title: a.title, body };
	}

	return {
		async observe(story) {
			// The dev stopped it: that comes before anything the agent may still do.
			const halted = story.stop ? await here(() => runs.halt(story, "the dev stopped it")) : [];
			if (halted.length > 0) return halted;
			// How a run ended is on this machine. It is taken first, and no trouble with a forge may hide it.
			const ended = await here(() => runs.observe(story));
			if (ended.length > 0) return ended;
			const watched = [...story.prs].filter(([repo]) => !isMerged(story, repo));
			// The issue is asked first: a merge closes it, so a PR looked at after that shows the merge.
			const dropped = await isDropped(story);
			const [answers, ...seen] = await Promise.all([answer(story), ...watched.map(([repo, pr]) => look(story, repo, pr))]);
			const home = seen.find((o) => o.type === "seen" && o.repo === story.home);
			const is = home?.type === "seen" ? home.state.is : null;
			// Merged or closed: whatever an agent is still doing, nobody waits for it.
			const over = dropped || is === "merged" || is === "closed" ? await here(() => runs.halt(story, dropped ? "the issue was closed" : `the ${story.home} PR was ${is}`)) : [];
			const homeMerged = is === "merged" || is === "unreachable";
			if (!dropped || homeMerged) return [...over, ...answers, ...seen, ...(over.length > 0 || is === "merged" || is === "closed" ? [] : await wishes(story))];
			return [...over, ...seen.filter((o) => o.type !== "seen" || o.repo !== story.home), { type: "seen", repo: story.home, state: { is: "closed" } }];
		},

		perform: (story, effect) => here(async () => {
			const a = assignment(story.id);
			switch (effect.do) {
				case "run":
					return runs.begin(story, effect, async () => {
						const [said, failed, issue] = await Promise.all([remarks(story, effect), failures(story, effect), issueNow(story)]);
						return { remarks: said, failures: failed, issue };
					});
				case "say":
					if (a.issue) await forge.say(a.issue.repo, a.issue.number, markOf(story, effect.key), withoutSecrets(await noteText(story, effect, a.issue), await own()));
					return;
				case "push":
					return w.push(runs.workspace(story), effect.repo, effect.sha);
				case "propose": {
					const base = a.repos.find((r) => r.name === effect.repo)?.base ?? "main";
					const target = targetOf(story, effect.repo);
					return { pr: await pullsAt(target).propose(target, { branch: a.branch, base, ...(await prText(story, effect.repo, effect.sha, true)) }) };
				}
				case "ready": {
					const pr = story.prs.get(effect.repo);
					if (!pr) throw new Error(`${effect.repo} has no PR`);
					const target = targetOf(story, effect.repo);
					return pullsAt(target).ready(target, pr.number, (await prText(story, effect.repo, effect.sha, false)).body);
				}
				case "release": {
					await w.release(runs.workspace(story));
					if (effect.scope === "workspace" || !a.issue) return;
					const clone = a.repos.find((r) => r.name === a.home)?.clone;
					if (!clone) throw new Error(`${story.id} has no home`);
					// Its spec is on the base now. A spec that never landed is kept, and so is one that moved on.
					if (a.spec && isMerged(story, story.home)) await w.deleteRemote(clone, a.spec.branch, a.spec.sha);
					for (const { name, clone } of a.repos.filter((r) => isMerged(story, r.name))) {
						const sha = pushedTo(story, name);
						// Only as we left it: when someone has pushed since, it may hold more than was merged. And no reason to hold up the end.
						if (sha) await w.deleteRemote(clone, a.branch, sha).catch((error: unknown) => log(`${story.id}: the branch ${a.branch} stays in ${name}: ${message(error)}`));
					}
					if (a.label) await forge.unlabel(a.issue.repo, a.issue.number, a.label);
					if (isMerged(story, story.home)) await forge.close(a.issue.repo, a.issue.number);
					// Last: from here another machine may take the issue.
					return locks.release(clone, a.issue.number);
				}
			}
		}),
	};
}
