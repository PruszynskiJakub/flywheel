/** How busy this machine is, whoever keeps it busy. */
import { cpus } from "node:os";
import type { Load } from "./kernel/tick.ts";

/** One second says little: a browser suite goes from 20% to 60% and back. */
const SAMPLE = 4000;

const spent = (): readonly [idle: number, all: number] =>
	cpus().reduce<[number, number]>(([idle, all], { times }) => [idle + times.idle, all + times.user + times.nice + times.sys + times.irq + times.idle], [0, 0]);

/** Memory that macOS could still give out, in percent. Null elsewhere: there only the processor counts. */
function freeMemory(): number | null {
	if (process.platform !== "darwin") return null;
	const { stdout } = Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.memorystatus_level"], { stderr: "ignore" });
	const level = Number.parseInt(stdout.toString(), 10);
	return Number.isInteger(level) ? level : null;
}

export async function machineLoad(ms = SAMPLE): Promise<Load> {
	const [idle, all] = spent();
	await new Promise((done) => setTimeout(done, ms));
	const [idleNow, allNow] = spent();
	return { busy: allNow > all ? 100 * (1 - (idleNow - idle) / (allNow - all)) : 0, freeMemory: freeMemory() };
}
