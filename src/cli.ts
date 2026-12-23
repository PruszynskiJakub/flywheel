#!/usr/bin/env bun
import { agentCommand } from "./agent/commands.ts";
import { hook } from "./agent/guard.ts";
import { exec } from "./exec.ts";
import { gitWith } from "./git/git.ts";

const [area, ...args] = process.argv.slice(2);
switch (area) {
	case "agent": {
		const reply = await agentCommand(args, { env: process.env, cwd: process.cwd(), exec, git: gitWith(exec), stdin: () => Bun.stdin.text() });
		console.log(reply.text);
		process.exit(reply.code);
		break;
	}
	case "hook": {
		const out = hook(args[0] ?? "", await Bun.stdin.text(), process.env);
		if (out) console.log(out);
		break;
	}
	default:
		console.error("Usage: flywheel agent <command> | flywheel hook <event>");
		process.exit(1);
}
