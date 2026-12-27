import { symlinkSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exec } from "../src/exec.ts";
import { boxOf, execIn } from "../src/run/sandbox.ts";
const root = realpathSync(mkdtempSync(join(tmpdir(), "fw-w-")));
const repo = join(root, "story/home");
const tmp = join(root, "run/scratch/tmp");
for (const dir of [join(repo, ".git"), tmp]) mkdirSync(dir, { recursive: true });
const box = boxOf({ repos: [{ path: repo, files: true, commits: true, locked: [] }], home: join(root, "story/.home"), tmp, read: [join(root, "story"), join(root, "run")], write: [join(root, "run/scratch")] });
symlinkSync("/nowhere/at/all", join(repo, "dangling"));
for (const recursive of [true, false]) {
	writeFileSync(join(repo, "watch.mjs"), `import { watch, writeFileSync } from "node:fs";
const dir = process.env.TMPDIR;
console.log(dir, process.version, process.execPath);
const seen = watch(dir, { recursive: ${recursive} }, (...a) => { console.log("seen", ...a); process.exit(0); });
seen.on("error", (e) => { console.error("error event", e); process.exit(1); });
setInterval(() => writeFileSync(dir + "/w", String(Math.random())), 100);
setTimeout(() => { console.error("nothing in 4 s"); process.exit(1); }, 4000);
`);
	for (const program of [process.execPath, "node"]) for (const [where, run] of [["box", execIn(exec, box)], ["plain", exec]] as const) {
		const r = await run({ argv: [program, "watch.mjs"], cwd: repo, env: { ...process.env, TMPDIR: tmp } });
		console.log(JSON.stringify({ where, program, recursive, ...r }));
	}
}
