#!/usr/bin/env bun
/**
 * A stand-in for `gh`, for tests that start the real command. Each call is a process of its own, so what GitHub holds
 * is in the file `github.json` next to it. No test needs the network or an account.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface FakePull {
	readonly number: number;
	readonly title: string;
	readonly body: string;
	readonly draft: boolean;
	state: "open" | "closed";
	readonly html_url: string;
	readonly head: { readonly ref: string; readonly repo: { readonly full_name: string } };
	readonly base: { readonly ref: string };
}
export interface GitHub {
	signedIn: boolean;
	online: boolean;
	/** What it knows about the repo. */
	repo: { full_name: string; private: boolean; archived: boolean; default_branch: string; permissions: { push: boolean } };
	labels: { name: string }[];
	pulls: FakePull[];
	issues: { number: number; title: string; body: string; state: string; html_url: string; labels: { name: string }[] }[];
	comments: { id: number; issue: number; body: string }[];
	/** Requests that are refused, such as `POST labels`. */
	refuses: string[];
	/** A shell command that runs before such a request is answered: what somebody else does meanwhile. */
	meanwhile: Record<string, string>;
	/** Every request that changes something. */
	writes: string[];
}

if (import.meta.main) {
	const file = join(dirname(process.argv[1] as string), "github.json");
	const state = JSON.parse(readFileSync(file, "utf8")) as GitHub;
	const fail = (line: string, code = 1): never => {
		console.error(line);
		process.exit(code);
	};
	const argv = process.argv.slice(2);
	if (argv[0] === "--version") {
		console.log("gh version 2.80.0 (a stand-in)");
		process.exit(0);
	}
	if (argv[0] === "auth") {
		console.log("gho_standin");
		process.exit(0);
	}
	const paged = argv.includes("--paginate");
	const method = argv.includes("--method") ? (argv[argv.indexOf("--method") + 1] as string) : "GET";
	const asked = argv.find((arg) => /^(repos\/|user$|graphql$)/.test(arg)) ?? fail(`the stand-in does not know: ${argv.join(" ")}`);
	const [path, query] = asked.split("?") as [string, string | undefined];
	const params = new URLSearchParams(query ?? "");
	const body = argv.includes("--input") ? (JSON.parse(readFileSync(0, "utf8")) as Record<string, unknown>) : {};

	if (!state.signedIn) fail("To get started with GitHub CLI, please run:  gh auth login", 4);
	if (!state.online) fail("error connecting to api.github.com");
	const reply = (value: unknown): never => {
		console.log(JSON.stringify(paged ? [value] : value));
		process.exit(0);
	};
	if (path === "user") reply({ login: "dev" });

	const { full_name } = state.repo;
	if (!path.toLowerCase().startsWith(`repos/${full_name}`.toLowerCase())) fail("gh: Not Found (HTTP 404)");
	const rest = path.slice(`repos/${full_name}`.length).replace(/^\//, "");
	const request = `${method} ${rest}`.trim();
	const meanwhile = state.meanwhile[request];
	if (meanwhile) {
		const { status, stderr } = spawnSync("sh", ["-c", meanwhile], { encoding: "utf8" });
		if (status !== 0) fail(`the stand-in could not do what somebody else does: ${stderr}`);
	}
	if (state.refuses.includes(request)) fail("gh: Resource not accessible by personal access token (HTTP 403)");
	const save = (): void => {
		if (method !== "GET") state.writes.push(request);
		writeFileSync(file, JSON.stringify(state));
	};

	const full = (pull: FakePull) => ({ ...pull, base: { ...pull.base, repo: { full_name, default_branch: state.repo.default_branch } } });
	const issue = /^issues\/(\d+)(\/comments)?$/.exec(rest);
	if (request === "GET") reply(state.repo);
	if (request === "GET labels") reply(state.labels);
	if (rest.startsWith("labels/")) reply(state.labels.find(({ name }) => name === decodeURIComponent(rest.slice(7))) ?? fail("gh: Not Found (HTTP 404)"));
	if (request === "POST labels") {
		if (state.labels.some(({ name }) => name.toLowerCase() === String(body.name).toLowerCase())) fail("gh: Validation Failed (HTTP 422)");
		state.labels.push({ name: String(body.name) });
		save();
		reply(body);
	}
	if (request === "GET pulls") {
		const [owner, ...ref] = (params.get("head") ?? "").split(":");
		// By the owner of the head, so a fork of somebody else is left out here; what the owner asked for is what counts.
		reply(state.pulls.filter((pull) => pull.state === (params.get("state") ?? "open") && pull.head.ref === ref.join(":") && (owner === full_name.split("/")[0] || pull.head.repo.full_name.startsWith(`${owner}/`))).map(full));
	}
	if (request === "POST pulls") {
		if (state.pulls.some((pull) => pull.state === "open" && pull.head.ref === body.head && pull.head.repo.full_name === full_name)) fail("gh: Validation Failed (HTTP 422)");
		const number = state.pulls.length + 1;
		const pull: FakePull = { number, title: String(body.title), body: String(body.body), draft: body.draft === true, state: "open", html_url: `https://github.com/${full_name}/pull/${number}`, head: { ref: String(body.head), repo: { full_name } }, base: { ref: String(body.base) } };
		state.pulls.push(pull);
		save();
		reply(full(pull));
	}
	if (request === "GET issues") reply(state.issues.filter(({ state: is, labels }) => is === "open" && labels.some(({ name }) => name === params.get("labels"))));
	if (issue) {
		const number = Number(issue[1]);
		if (!issue[2]) reply(state.issues.find((one) => one.number === number) ?? fail("gh: Not Found (HTTP 404)"));
		if (method === "POST") {
			state.comments.push({ id: state.comments.length + 1, issue: number, body: String(body.body) });
			save();
			reply({});
		}
		reply(state.comments.filter((one) => one.issue === number).map(({ id, body }) => ({ id, body, author_association: "OWNER", user: { type: "User", login: "dev" }, html_url: "", created_at: "2026-01-01T00:00:00Z" })));
	}
	fail(`the stand-in does not know: ${request}`);
}
