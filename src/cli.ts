#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import { agentCommand } from "./agent/commands.ts";
import { serve } from "./agent/mcp.ts";
import { shell } from "./agent/shell.ts";
import { hook } from "./agent/guard.ts";
import pkg from "../package.json" with { type: "json" };
import { diskText, freePercent } from "./disk.ts";
import { exec } from "./exec.ts";
import { githubApi } from "./forge/api.ts";
import { github } from "./forge/github.ts";
import { gitWith } from "./git/git.ts";
import { init, readFlags } from "./init/init.ts";
import { awaitedPull } from "./init/look.ts";
import { terminal } from "./init/questions.ts";
import { machineLoad } from "./load.ts";
import { loadMachine, loadRepo } from "./intake/config.ts";
import { inbox, isOver, latest, repoOfStory } from "./intake/intake.ts";
import { held, readAll, taking } from "./kernel/tick.ts";
import type { Story } from "./kernel/story.ts";
import { readContext } from "./run/context.ts";
import { notesOf } from "./run/friction.ts";
import { runDirOf } from "./run/runs.ts";
import { launchdFile } from "./service.ts";
import { day, doctor, doctorText } from "./view/doctor.ts";
import { heldText, logsText, outageText, statusText, untakenText, wantsAgent } from "./view/status.ts";
import { frictionText, outcomeOf, statsText } from "./view/stats.ts";
import { flywheelHome, journalOf, locksSeenBy, watch, watching } from "./watch.ts";

const USAGE = `Usage: flywheel <command>

  init [<path>] [<flags>]        set up a repo and this machine; see below
  watch [--once]                 take in labelled issues and move every story on; one per machine
  run [<owner/name>] <issue>     start on an issue, or go on with a story that stopped
  stop [<owner/name>] <issue>    end its agent now; \`run\` goes on with it
  status [--stats]               what every story is doing, or how the work has gone so far
  friction [<owner/name>]        what agents say cost them time
  logs [<owner/name>] <issue>    a story's runs, and the last of what its agent did
  unlock [<owner/name>] <issue>  free an issue that a machine holds which is gone for good
  service                        print a launchd file that keeps the watch running (macOS)
  doctor                         check this machine and its repos
  --version                      which Flywheel this is

The repo may be left out in its own folder, or when there is only one.

flywheel init works in the clone you are in, or in the one at <path>. It asks what it cannot find out, shows what it is
about to do, and opens a PR with the repo's setup. Each flag answers a question. Without a terminal nothing is asked.

  --check "<command>"            a command that must pass before a builder may finish; may be given several times
  --no-checks                    the repo has no checks
  --builder <names>              executors that build, the preferred first, with commas in between
  --reviewer <names>             executors that review
  --ci, --no-ci                  whether PRs wait for CI
  --public                       work in this repo although it is public
  --yes                          do not ask before the changes are made`;

const home = flywheelHome();
const fail = (text: string): never => {
	console.error(text);
	process.exit(1);
};

function target(args: readonly string[]): { readonly repo: string; readonly issue: number; readonly path: string } {
	const issue = Number(args.at(-1)?.replace(/^#/, ""));
	if (args.length === 0 || args.length > 2 || !Number.isInteger(issue) || issue < 1) return fail(USAGE);
	const loaded = loadMachine(home);
	if ("problems" in loaded) return fail(loaded.problems.join("\n"));
	const { repos } = loaded.ok;
	const here = process.cwd();
	const repo = args.length === 2 ? repos.find((r) => r.slug === args[0]) : (repos.find((r) => here === resolve(r.path) || here.startsWith(resolve(r.path) + sep)) ?? (repos.length === 1 ? repos[0] : undefined));
	return repo ? { repo: repo.slug, issue, path: repo.path } : fail(`Name one of the repos in the machine config: ${repos.map((r) => r.slug).join(", ") || "there are none"}`);
}

/** The issue's latest story. */
function storyOf(repo: string, issue: number): Story | null {
	try {
		return latest(journalOf(home), repo, issue).story;
	} catch (error) {
		return fail(`The story of ${repo}#${issue} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
	}
}

const asAgent = (argv: readonly string[], stdin: () => Promise<string>) => agentCommand(argv, { env: process.env, cwd: process.cwd(), exec, git: gitWith(exec), stdin });
const serveTools = (): Promise<void> => serve(readContext(process.env)?.role ?? null, (argv, stdin) => asAgent(argv, async () => stdin));

const [area, ...args] = process.argv.slice(2);
switch (area) {
	case "init": {
		try {
			const { path, flags } = readFlags(args);
			process.exit(await init({ home: resolve(home), cwd: path, exec, flags, terminal: process.stdin.isTTY ? terminal : null, say: console.log }));
		} catch (error) {
			fail(error instanceof Error ? error.message : String(error));
		}
		break;
	}
	case "watch": {
		const stop = new AbortController();
		for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());
		await watch({ home, exec, load: machineLoad }, args.includes("--once"), stop.signal).catch((error: Error) => fail(error.message));
		// A fetch that was left to end by itself must not hold this process.
		process.exit(0);
	}
	case "run": {
		const { repo, issue } = target(args);
		const story = storyOf(repo, issue);
		const open = story !== null && !isOver(story, Date.now());
		if (open && !story.stop) fail(`Already under way.\n${statusText([story], Date.now())}\n\nTo ask for a change, write a comment that starts with \`Flywheel:\` on the issue or the PR.`);
		inbox(home).ask(repo, issue);
		console.log(`${open ? "Going on with" : "Asked for"} ${repo}#${issue}. ${watching(home) ? "The watch picks it up on its next pass." : "No watch is running: start it with `flywheel watch`."}`);
		break;
	}
	case "stop": {
		const { repo, issue } = target(args);
		const story = storyOf(repo, issue);
		if (!story || isOver(story, Date.now())) fail(`${repo}#${issue} has no story under way: there is nothing to stop.`);
		if (story?.stop) fail(`It has stopped already.\n${statusText([story], Date.now())}`);
		inbox(home).ask(repo, issue, "stop");
		console.log(`Stopping ${repo}#${issue}. ${watching(home) ? "The watch ends its agent on its next pass." : "No watch is running, so nothing happens until you start it with `flywheel watch`."}`);
		break;
	}
	case "status": {
		const journal = journalOf(home);
		const { stories, broken } = readAll(journal);
		if (args.includes("--stats")) {
			console.log(statsText(stories.map(({ id }) => outcomeOf(journal.read(id), Date.now())), stories.flatMap((story) => notesOf(home, story))));
			if (broken.length > 0) console.log(`\nNot counted, as their journals cannot be read: ${broken.map(({ id }) => id).join(", ")}`);
			break;
		}
		if (stories.length > 0 || broken.length === 0) console.log(statusText(stories, Date.now()));
		if (broken.length > 0) console.log(`${stories.length > 0 ? "\n" : ""}CANNOT BE READ, so nothing happens with it until you repair the file:\n${broken.map(({ id, why }) => `${id}\n    ${why}`).join("\n")}`);
		const trouble = outageText(stories, Date.now());
		if (trouble) console.log(`\n${trouble}`);
		const loaded = loadMachine(home);
		if ("problems" in loaded) console.log(`\nTHE CONFIG IS BROKEN. A watch that is running goes on with the one before:\n${loaded.problems.join("\n")}`);
		else {
			const full = existsSync(home) ? diskText(freePercent(home), loaded.ok.minFreePercent) : null;
			if (full) console.log(`\nDISK ALMOST FULL: ${full}.`);
			const taken = taking(stories, Date.now());
			if (taken >= loaded.ok.cap) console.log(`\nNO ROOM: ${taken} stories need the ${loaded.ok.cap} places for agents (\`cap\`). More issues are taken when one is free.`);
			else if (!trouble) {
				const since = stories.filter((story) => wantsAgent(story, Date.now())).map((story) => journal.read(story.id).at(-1)?.at ?? 0);
				const hold = since.length > 0 ? await held(stories, Math.min(...since), Date.now(), () => machineLoad(1500), loaded.ok.busyPercent) : null;
				if (hold) console.log(`\n${heldText(hold)}`);
			}
			const git = gitWith(exec, loaded.ok.bins.git);
			// A person waits for this one.
			const forge = github(githubApi((request) => exec({ ...request, timeoutMs: 10_000 }), loaded.ok.bins.gh));
			const said = loaded.ok.repos.map(async (repo): Promise<string> => {
				// As last fetched: the same that the watch goes by.
				const config = await loadRepo(git, repo).catch((error: Error) => ({ problems: [`${repo.slug}: ${error.message}`] }));
				const pull = "absent" in config ? await awaitedPull(forge, repo.slug) : null;
				if (pull) return `${repo.slug} WAITS FOR ITS SETUP PR: ${pull.url}\nNothing starts there until you merge it.`;
				if ("problems" in config) return `THE CONFIG OF ${repo.slug} IS BROKEN, so nothing new starts there:\n${config.problems.join("\n")}`;
				try {
					const text = untakenText(repo.slug, await forge.labelled(repo.slug, config.ok.label), journal, Date.now());
					return text && `${text}${watching(home) ? ". The watch looks again within a minute; if it stays like this, see the issue or `watch.log`" : ""}`;
				} catch (error) {
					return `New issues of ${repo.slug} are not shown: ${error instanceof Error ? error.message : String(error)}`;
				}
			});
			for (const text of await Promise.all(said)) if (text) console.log(`\n${text}`);
		}
		if (!watching(home)) console.log("\nNo watch is running: start it with `flywheel watch`.");
		break;
	}
	case "friction": {
		const { stories } = readAll(journalOf(home));
		const [repo] = args;
		if (repo !== undefined && !stories.some(({ id }) => repoOfStory(id) === repo)) fail(`${repo} has no stories here.`);
		console.log(frictionText(stories.filter(({ id }) => repo === undefined || repoOfStory(id) === repo).flatMap((story) => notesOf(home, story))));
		break;
	}
	case "logs": {
		const { repo, issue } = target(args);
		const story = storyOf(repo, issue);
		console.log(story ? logsText(story, Date.now(), (run) => runDirOf(home, story.id, run.id)) : `${repo}#${issue} has no story.`);
		break;
	}
	case "unlock": {
		const { repo, issue, path } = target(args);
		const story = storyOf(repo, issue);
		if (story && !isOver(story, Date.now())) fail(`This machine works on ${repo}#${issue}. To drop the work, close the issue; to pause it, use \`flywheel stop\`.`);
		const held = await locksSeenBy(home, gitWith(exec)).breakOpen(path, issue).catch((error: Error) => fail(error.message));
		console.log(held ? `${repo}#${issue} is free. ${held.mine ? "This" : "Another"} machine had held it since ${day(held.at)}. Work that it did not push is only there.` : `Nobody holds ${repo}#${issue}.`);
		break;
	}
	case "service":
		console.log(launchdFile({ argv: [process.execPath, import.meta.path, "watch"], home: resolve(home), path: process.env.PATH ?? "" }).trimEnd());
		break;
	case "doctor": {
		const checks = await doctor(home, exec);
		console.log(doctorText(checks));
		process.exit(checks.some((check) => check.is === "wrong") ? 1 : 0);
		break;
	}
	case "agent": {
		const reply = await asAgent(args, () => Bun.stdin.text());
		console.log(reply.text);
		process.exit(reply.code);
		break;
	}
	case "mcp":
		await serveTools();
		break;
	case "box":
		process.exit(await shell(args[0] ?? "", process.env, process.cwd(), serveTools));
		break;
	case "hook": {
		const out = hook(args[0] ?? "", await Bun.stdin.text(), process.env);
		if (out) console.log(out);
		break;
	}
	case "version":
	case "--version":
		console.log(pkg.version);
		break;
	case "help":
	case "--help":
	case undefined:
		console.log(USAGE);
		break;
	default:
		fail(`There is no command "${area}".\n\n${USAGE}`);
}
