import { existsSync } from "node:fs";
import type { Exec } from "../exec.ts";
import { githubApi } from "../forge/api.ts";
import { gitWith } from "../git/git.ts";
import { type Home, loadMachine, loadRepo, machineFile, type Member, rolesOf } from "../intake/config.ts";
import { isTelling } from "../wall.ts";
import { pullsWith, watching } from "../watch.ts";

export interface Check {
	readonly what: string;
	/** `note`: worth knowing, and nothing is broken. */
	readonly is: "ok" | "note" | "wrong";
	readonly detail: string;
}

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
	const tools = [attempt("git", version(machine.bins.git)), attempt("claude", version(machine.bins.claude)), attempt("GitHub login", async () => (await api<{ login: string }>("GET", "user")).login)];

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

	const repos = machine.repos.map(async (repo): Promise<Check[]> => {
		if (!existsSync(repo.path)) return [{ what: repo.slug, is: "wrong", detail: `${repo.path} does not exist` }];
		const reach = await attempt(`${repo.slug} origin`, async () => {
			await git.remote(repo.path, "ls-remote", "--exit-code", "origin", "HEAD");
			return git(repo.path, "remote", "get-url", "origin");
		});
		const config = await loadRepo(git, repo).catch((error: unknown) => ({ problems: [message(error)] }));
		if ("problems" in config) return [reach, ...config.problems.map((detail): Check => ({ what: `${repo.slug} config`, is: "wrong", detail }))];
		const { label, checks, members } = config.ok;
		const roles = rolesOf(config.ok, machine);
		return [
			reach,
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
