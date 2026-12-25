import { statfsSync } from "node:fs";

/** How much of the disk that holds this folder is free, in percent. */
export function freePercent(dir: string): number {
	const { bavail, blocks } = statfsSync(dir);
	return blocks === 0 ? 100 : (100 * bavail) / blocks;
}

/** Why no new story is started. Null when there is room. */
export const diskText = (free: number, least: number): string | null => (free < least ? `only ${free.toFixed(1)}% of the disk is free (\`minFreePercent\` is ${least}), so no new story is started` : null);
