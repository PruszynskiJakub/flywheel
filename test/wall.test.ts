import { expect, test } from "bun:test";
import { workspaces } from "../src/git/workspace.ts";
import { codeCrossings, textCrossings } from "../src/wall.ts";
import { commitAll, git, realRepos, write } from "./git/repos.ts";

const wall = { slug: "me/acme-home", issue: 7 };

test("what a text gives away", () => {
	const crosses = (text: string): boolean => textCrossings(text, wall).length > 0;
	for (const text of ["me/acme-home", "https://github.com/Me/Acme-Home/issues/9", "in acme-home.", "Log in (#7)", "#7: log in", "closes issue 7", "GH-7", "see .agents/specs/7-x", "![a](evidence/0123456789ab.png)"]) expect([text, crosses(text)]).toEqual([text, true]);
	for (const text of ["acme-home-page", "my-acme-home", "acme/api#7", "#77", "&#7;", "x.agents/y", "7 tissues", "evidence/of.txt", "Merge remote-tracking branch 'origin/main' into flywheel/7-login"]) expect([text, crosses(text)]).toEqual([text, false]);
	// A plain word stands for many things; only the whole name counts.
	expect(textCrossings("the app", { slug: "me/app", issue: 7 })).toEqual([]);
	expect(textCrossings("me/app", { slug: "me/app", issue: 7 })).toHaveLength(1);
});

test("in code a bare number is no issue, and a repo's own .agents/ may be named", () => {
	for (const line of ["color: #7", "read .agents/skills/x"]) expect(codeCrossings(line, wall)).toEqual([]);
	for (const line of ["// from acme-home", '"me/acme-home"', "see .agents/specs/7-x/spec.md"]) expect(codeCrossings(line, wall)).toHaveLength(1);
});

test("nothing that names the home is pushed to a member, from any commit", async () => {
	const { ws, at } = await realRepos(["api", "home"]);
	const w = workspaces(git);
	const walled = { ...ws, sites: ws.sites.map((site) => (site.name === "home" ? site : { ...site, wall })) };
	await w.prepare(walled);
	expect(await w.hasWork(walled, "api")).toBe(false);
	const api = `${ws.dir}/api`;
	const said = async (name = "api"): Promise<string> => (await w.crossings(walled, name, await git(`${ws.dir}/${name}`, "rev-parse", "HEAD"))).join("\n");

	// What the member says already is not ours to judge, also when it comes in with a merge.
	const mate = at("mate", "api");
	write(mate, "old.txt", "acme-home\n");
	await commitAll(mate, "From acme-home (#7)");
	await git(mate, "push", "--quiet", "origin", "HEAD:main");
	write(api, "a.txt", "one\n");
	await commitAll(api, "Add a");
	await w.prepare(walled);
	await w.mergeBase(walled, "api");
	expect(await said()).toBe("");
	expect(await w.hasWork(walled, "api")).toBe(true);

	const clean = await git(api, "rev-parse", "HEAD");
	write(api, "b.txt", "// see acme-home\n");
	write(api, "ünï b.txt", "-- a/x\n++ me/acme-home\n");
	write(api, ".agents/x.md", "x\n");
	const leak = (await commitAll(api, "Add b (#7)")).slice(0, 7);
	for (const file of ["b.txt", "ünï b.txt", ".agents/x.md"]) await git(api, "rm", "--quiet", file);
	await git(api, "commit", "--quiet", "-m", "Undo");
	const found = await said();
	for (const part of [`the commit message names the home's issue, #7 (${leak}`, `a line in b.txt names the home, acme-home (${leak}`, "a line in ünï b.txt names the home, me/acme-home", ".agents/x.md is there"]) expect(found).toContain(part);
	const head = await git(api, "rev-parse", "HEAD");
	expect(String(await w.push(walled, "api", head).catch(String))).toContain("not pushed to api");
	expect(await git(at("origin", "api"), "for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");

	// Settled in a merge, so no commit of ours shows it as a patch.
	await git(api, "reset", "--quiet", "--hard", clean);
	write(mate, "a.txt", "two\n");
	await commitAll(mate, "Theirs");
	await git(mate, "push", "--quiet", "origin", "HEAD:main");
	await w.prepare(walled);
	expect(await w.mergeBase(walled, "api")).toEqual(["a.txt"]);
	write(api, "a.txt", "acme-home\n");
	await commitAll(api, "Merge main");
	expect(await said()).toBe("a line in a.txt names the home, acme-home (a merge)");

	// The home may say all of it.
	write(`${ws.dir}/home`, ".agents/specs/x.md", "acme-home #7\n");
	await commitAll(`${ws.dir}/home`, "me/acme-home#7");
	expect(await said("home")).toBe("");
});
