/** pi gives this module to its extensions. It is no dependency of Flywheel's. */
declare module "@earendil-works/pi-coding-agent" {
	export interface Spawned {
		readonly command: string;
		readonly cwd: string;
		readonly env: Readonly<Record<string, string | undefined>>;
	}
	export function createBashTool(cwd: string, options: { readonly spawnHook: (spawned: Spawned) => Spawned }): object;
}
