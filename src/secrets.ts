/**
 * Secrets in what is about to leave this machine. It knows the shapes of common tokens, and the tokens this
 * machine itself uses. What it finds is named by its kind only: the finding ends up in logs and on issues.
 */
import type { Exec } from "./exec.ts";

const KINDS: readonly (readonly [string, RegExp])[] = [
	["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/g],
	["a GitLab token", /\bgl(?:pat|oas|dt|rt|cbt|ptt|agent|soat)-[\w.-]{20,}/g],
	["an Anthropic key", /\bsk-ant-[\w-]{24,}/g],
	["an OpenAI key", /\bsk-(?:proj|svcacct|admin)-[\w-]{24,}/g],
	["an AWS key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
	["a Google key", /\bAIza[\w-]{35}/g],
	["a Slack token", /\bxox[abeoprs]-[\w-]{20,}/g],
	["a Stripe key", /\b[rs]k_live_[A-Za-z0-9]{20,}/g],
	["an npm token", /\bnpm_[A-Za-z0-9]{36}/g],
	// Code that reads keys names the first line; only a key goes on after it.
	["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\s|\\[nr])+[A-Za-z0-9+/=]{40,}/g],
];

/** An example, such as `ghp_xxxxxxxx` or `AKIAIOSFODNN7EXAMPLE`. */
const isSample = (found: string): boolean => /example/i.test(found) || new Set(found.replace(/^.*?[_-]/, "")).size < 8;

export const OWN = "a token that this machine uses";

/** The kinds of secret in a text, each once. */
export function secretsIn(text: string, own: readonly string[] = []): string[] {
	const kinds = KINDS.filter(([, shape]) => (text.match(shape) ?? []).some((found) => !isSample(found))).map(([kind]) => kind);
	return [...kinds, ...(kinds.length === 0 && own.some((secret) => text.includes(secret)) ? [OWN] : [])];
}

/** The text with every secret in it replaced by its kind. */
export function withoutSecrets(text: string, own: readonly string[] = []): string {
	let out = text;
	for (const [kind, shape] of KINDS) out = out.replace(shape, (found) => (isSample(found) ? found : `[${kind}, taken out]`));
	for (const secret of own) out = out.replaceAll(secret, `[${OWN}, taken out]`);
	return out;
}

/** How a variable that holds a secret is called. */
export const NAMED = /(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ACCESS_KEY|PRIVATE_KEY)$/i;
/** Shorter ones turn up in ordinary text. */
const LEAST = 16;

/** Asked for once, and only when there is something to look through. `hosts`: the GitLabs in use. */
export function ownSecrets(exec: Exec, { gh = "gh", glab = "glab", hosts = [] }: { readonly gh?: string; readonly glab?: string; readonly hosts?: Iterable<string> }, env: Readonly<Record<string, string | undefined>> = process.env): () => Promise<readonly string[]> {
	const said = async (...argv: [string, ...string[]]): Promise<string> => {
		const { code, stdout } = await exec({ argv, timeoutMs: 20_000 });
		return code === 0 ? stdout.trim() : "";
	};
	let known: Promise<readonly string[]> | null = null;
	return () =>
		(known ??= (async () => {
			const named = Object.entries(env).flatMap(([name, value]) => (value && NAMED.test(name) ? [value.trim()] : []));
			const logins = await Promise.all([said(gh, "auth", "token"), ...[...hosts].map((host) => said(glab, "config", "get", "token", "--host", host))]);
			return [...new Set([...named, ...logins])].filter((value) => value.length >= LEAST && !/[\s/]/.test(value));
		})());
}
