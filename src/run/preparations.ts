/** Runs that are being prepared beside the passes of the watch. In memory only: after a restart they begin again. */
import type { RunId, StoryId } from "../kernel/fact.ts";
import type { Background } from "../git/workspace.ts";

interface Preparation {
	readonly run: RunId;
	readonly giveUp: AbortController;
	/** Settles when nothing of it is at work any more. Never throws. */
	readonly over: Promise<void>;
	/** How it went, once it is over. */
	result: { readonly error: unknown } | "done" | null;
}

export type Preparations = ReturnType<typeof preparations>;

/** `onOver` hears of each that has come to its end by itself, well or not. */
export function preparations(onOver: () => void = () => {}) {
	const under = new Map<StoryId, Preparation>();
	/** For each clone, the end of the line. */
	const lines = new Map<string, Promise<unknown>>();
	let closed = false;

	/** Waits for the work or for the signal, whichever comes first. */
	async function orGivenUp<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
		const gaveUp = Promise.withResolvers<never>();
		const stop = (): void => gaveUp.reject(signal.reason);
		if (signal.aborted) stop();
		signal.addEventListener("abort", stop, { once: true });
		try {
			return await Promise.race([work, gaveUp.promise]);
		} finally {
			signal.removeEventListener("abort", stop);
		}
	}

	async function inTurn<T>(signal: AbortSignal, what: string, work: () => Promise<T>): Promise<T> {
		const before = lines.get(what) ?? Promise.resolve();
		const mine = Promise.withResolvers<void>();
		const line = before.then(() => mine.promise);
		lines.set(what, line);
		try {
			// Who gives up does not wait for its turn; the next in line still does.
			await orGivenUp(signal, before);
			return await work();
		} finally {
			mine.resolve();
			if (lines.get(what) === line) lines.delete(what);
		}
	}

	/** Gives up what is prepared for a story, unless it is for this run. Afterwards nothing of it is at work. */
	async function giveUp(story: StoryId, except: RunId | null = null): Promise<void> {
		const found = under.get(story);
		if (!found || found.run === except) return;
		found.giveUp.abort();
		await found.over;
		if (under.get(story) === found) under.delete(story);
	}

	return {
		giveUp,

		has: (story: StoryId): boolean => under.has(story),

		/** Does it now, or not at all when somebody works on the same thing. Returns whether it was done. */
		async unlessBusy(what: string, work: () => Promise<unknown>): Promise<boolean> {
			if (lines.has(what)) return false;
			await inTurn(new AbortController().signal, what, work);
			return true;
		},

		/** Begins the work, or says how it stands. Throws what the work threw, once; asked again after that, it begins anew. */
		async begin(story: StoryId, run: RunId, work: (background: Background) => Promise<void>): Promise<"not yet" | void> {
			await giveUp(story, run);
			const found = under.get(story);
			if (found) {
				if (found.result === null) return "not yet";
				under.delete(story);
				if (found.result === "done") return;
				throw found.result.error;
			}
			if (closed) return "not yet";
			const abort = new AbortController();
			const { signal } = abort;
			const { promise, resolve } = Promise.withResolvers<void>();
			const mine: Preparation = { run, giveUp: abort, over: promise, result: null };
			under.set(story, mine);
			void (async () => {
				try {
					await work({ signal, inTurn: (what, inner) => inTurn(signal, what, inner), leave: (inner) => orGivenUp(signal, inner) });
					mine.result = "done";
				} catch (error) {
					mine.result = { error };
				}
				resolve();
				if (!signal.aborted) onOver();
			})();
			return "not yet";
		},

		/** Waits for all that is under way. */
		async settled(): Promise<void> {
			await Promise.all([...under.values()].map(({ over }) => over));
		},

		/** Gives everything up, and begins nothing more. */
		async close(): Promise<void> {
			closed = true;
			await Promise.all([...under.keys()].map((story) => giveUp(story)));
		},
	};
}
