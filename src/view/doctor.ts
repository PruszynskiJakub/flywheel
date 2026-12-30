import { skillName } from "../run/skills.ts";
import { existsSync } from "node:fs";
import { diskText, freePercent } from "../disk.ts";
import type { Exec } from "../exec.ts";
import { githubApi } from "../forge/api.ts";
import { github } from "../forge/github.ts";
import { gitWith } from "../git/git.ts";
import { awaitedPull } from "../init/look.ts";
import { type Home, loadMachine, loadRepo, machineFile, type Member, rolesOf } from "../intake/config.ts";
import { isOver, latest } from "../intake/intake.ts";
import type { Millis } from "../kernel/fact.ts";
import { isTelling } from "../wall.ts";
import { canHide } from "../run/credentials.ts";
import { boxTrouble } from "../run/sandbox.ts";
import { journalOf, locksSeenBy, pullsWith, watching } from "../watch.ts";

export interface Check {
	readonly what: string;
	/** `note`: worth knowing, and nothing is broken. */
	readonly is: "ok" | "note" | "wrong";
	readonly detail: string;
}

export const day = (at: Millis): string => new Date(at).toISOString().slice(0, 10);

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Looks at everything a story needs, and changes nothing. */
export async function doctor(home: string, exec: Exec): Promise<Check[]> {
	const out: Check[] = [];
	const loaded = loadMachine(home);
	if ("problems" in loaded) return loaded.problems.map((detail) => ({ what: "machine config", is: "wrong", detail }));
	const machine = loaded.ok;
	out.push({ what: "machine config", is: "ok", detail: machineFile(home) });
	const pid = watching(home);
	out.push({ what: "watch", is: pid ? "ok" : "note", detail: pid ? `running (pid ${pid})` : "not running: start it with `flywheel watch`" });

	out.push({ what: "notify", is: machine.notify ? "ok" : "note", detail: machine.notify ?? "not set, so nobody tells you when a story waits for you" });

	const wrong = machine.sandbox === "none" ? null : boxTrouble();
	const besides = [...(machine.mayRead.length > 0 ? [`they may read ${machine.mayRead.join(", ")}`] : []), ...(machine.mayWrite.length > 0 ? [`they may write ${machine.mayWrite.join(", ")}`] : [])];
	out.push(
		machine.sandbox === "none"
			? { what: "sandbox", is: "note", detail: `turned off (\`sandbox: none\`): agents' commands can do all that you can${canHide() ? ", but not read your usual logins" : ", and read your logins"}` }
			: { what: "sandbox", is: wrong ? "wrong" : besides.length > 0 ? "note" : "ok", detail: wrong ? `${wrong}, so no agent is started` : ["agents' commands run in one", ...besides].join("; ") },
	);

	out.push({ what: "skills", is: machine.skills.length > 0 ? "ok" : "note", detail: machine.skills.map(skillName).join(", ") || "none: `skills` in the machine config names folders of them" });

	const free = freePercent(home);
	const full = diskText(free, machine.minFreePercent);
	out.push({ what: "disk", is: full ? "wrong" : "ok", detail: full ?? `${free.toFixed(0)}% free` });

	const git = gitWith(exec, machine.bins.git);
	const api = githubApi(exec, machine.bins.gh);
	const pullsAt = pullsWith(exec, machine.bins);
	const attempt = async (what: string, run: () => Promise<string>): Promise<Check> => {
		try {
			return { what, is: "ok", detail: await run() };
		} catch (error) {
			return { what, is: "wrong", detail: message(error) };
		}
	};
	const version = (bin: string) => async (): Promise<string> => {
		const { code, stdout, stderr } = await exec({ argv: [bin, "--version"], timeoutMs: 20_000 });
		if (code !== 0) throw new Error(`\`${bin} --version\` failed: ${stderr.trim().split("\n")[0]}`);
		return stdout.trim().split("\n")[0] ?? "";
	};
	const tools = [attempt("git", version(machine.bins.git)), attempt("claude", version(machine.bins.claude)), ...(Object.values(machine.executors).some(({ harness }) => harness === "pi") ? [attempt("pi", version(machine.bins.pi))] : []), attempt("GitHub login", async () => (await api<{ login: string }>("GET", "user")).login)];

	const checksOf = (what: string, checks: readonly string[]): Check =>
		checks.length > 0 ? { what: `${what} checks`, is: "ok", detail: checks.join(", ") } : { what: `${what} checks`, is: "wrong", detail: "there are none, so a builder can finish with broken code" };

	async function memberChecks(home: Home, { name, slug, gitlab, origin, base, reference, checks }: Member): Promise<Check[]> {
		const what = `${home.slug} > ${name}`;
		return [
			await attempt(what, async () => {
				await git.remote(home.path, "ls-remote", "--exit-code", origin as string, `refs/heads/${base}`);
				if (reference) return `${origin}, read only`;
				if (!(await pullsAt({ gitlab }).mayPropose(slug))) throw new Error(`you may not push to ${slug} and open PRs there`);
				return origin as string;
			}),
			...(reference ? [] : [checksOf(what, checks)]),
		];
	}

	/** Issues held without a story of this machine: another one works on them, or one that is gone. */
	async function lockChecks({ slug, path }: Home): Promise<Check[]> {
		const locks = await locksSeenBy(home, git).held(path);
		return locks.flatMap(({ issue, mine, at }): Check[] => {
			const { story } = latest(journalOf(home), slug, issue);
			if (mine && story && !isOver(story, Date.now())) return [];
			return [{ what: `${slug}#${issue} lock`, is: "note", detail: `held by ${mine ? "this machine, without a story here," : "another machine"} since ${day(at)}. If nobody works on it any more: \`flywheel unlock ${slug} ${issue}\`` }];
		});
	}

	const repos = machine.repos.map(async (repo): Promise<Check[]> => {
		if (!existsSync(repo.path)) return [{ what: repo.slug, is: "wrong", detail: `${repo.path} does not exist` }];
		const reach = await attempt(`${repo.slug} origin`, async () => {
			await git.remote(repo.path, "ls-remote", "--exit-code", "origin", "HEAD");
			return git(repo.path, "remote", "get-url", "origin");
		});
		const config = await loadRepo(git, repo).catch((error: unknown) => ({ problems: [message(error)] }));
		const pull = "absent" in config ? await awaitedPull(github(api), repo.slug) : null;
		if (pull) return [reach, { what: `${repo.slug} config`, is: "note", detail: `waits for its setup PR: ${pull.url}. Nothing starts there until you merge it` }];
		if ("problems" in config) return [reach, ...config.problems.map((detail): Check => ({ what: `${repo.slug} config`, is: "wrong", detail }))];
		const { label, checks, members } = config.ok;
		const visible = await attempt(`${repo.slug} readers`, async () => {
			const open = !(await api<{ private: boolean }>("GET", `repos/${repo.slug}`)).private;
			if (open && !config.ok.public) throw new Error("it is public, and strangers can write to your agents there. Set `public: true` in its config if that is fine; until then nothing starts");
			return open ? "public, and its config allows it" : "private";
		});
		const roles = rolesOf(config.ok, machine);
		return [
			reach,
			visible,
			...(reach.is === "ok" ? await lockChecks(repo).catch((error: unknown): Check[] => [{ what: `${repo.slug} locks`, is: "wrong", detail: message(error) }]) : []),
			{ what: `${repo.slug} config`, is: "ok", detail: `base ${config.ok.base}${members.length > 0 ? `, members ${members.map((m) => m.name).join(", ")}` : ""}` },
			"ok" in roles
				? { what: `${repo.slug} roles`, is: "ok", detail: `builder ${roles.ok.builder.model}, reviewer ${roles.ok.reviewer.model}` }
				: { what: `${repo.slug} roles`, is: "wrong", detail: roles.problems.join("; ") },
			// A home that has members may hold no code of its own.
			...(checks.length > 0 || members.length === 0 ? [checksOf(repo.slug, checks)] : []),
			await attempt(`${repo.slug} label`, async () => (await api<{ name: string }>("GET", `repos/${repo.slug}/labels/${encodeURIComponent(label)}`)).name),
			...(members.length > 0 && !isTelling(repo.slug) ? [{ what: `${repo.slug} name`, is: "note", detail: `one plain word, so it is kept out of the members only when written as ${repo.slug}` } satisfies Check] : []),
			...(await Promise.all(members.map((member) => memberChecks(repo, member)))).flat(),
		];
	});
	return [...out, ...(await Promise.all([...tools])), ...(await Promise.all(repos)).flat()];
}

export const doctorText = (checks: readonly Check[]): string => checks.map(({ what, is, detail }) => `${{ ok: "ok   ", note: "note ", wrong: "WRONG" }[is]} ${what}: ${detail}`).join("\n");
