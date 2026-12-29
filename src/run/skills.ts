/** The skills agents choose from: the dev's own, from the folders in the machine config. Flywheel has none itself. See record 14. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isMap, parseYaml } from "../intake/shape.ts";
import { RUN } from "./context.ts";

export const skillName = (path: string): string => basename(path);

/** The part between the `---` lines. */
const frontOf = (path: string): string => readFileSync(join(path, "SKILL.md"), "utf8").split(/^---\s*$/m)[1] ?? "";

const PLUGIN = "flywheel";
/** What an agent calls the skill by, and what the skill says of itself. */
export function aboutSkill(path: string): { readonly name: string; readonly about: string } {
	const front = parseYaml(frontOf(path));
	const about = "ok" in front && isMap(front.ok) ? front.ok.description : null;
	return { name: `${PLUGIN}:${skillName(path)}`, about: typeof about === "string" ? about.replace(/\s+/g, " ").trim() : "it does not say what it is for" };
}

const isSkill = (path: string): boolean => existsSync(join(path, "SKILL.md"));
/** Its author wants a person to start it, so no agent is offered it. */
const isForPeople = (path: string): boolean => /^disable-model-invocation:\s*true\s*$/m.test(frontOf(path));

/** Each folder is a skill, or holds skills. */
export function findSkills(folders: readonly string[]): { readonly skills: readonly string[]; readonly problems: readonly string[] } {
	const problems: string[] = [];
	const found = new Set<string>();
	for (const folder of folders) {
		const here = isSkill(folder) ? [folder] : existsSync(folder) ? readdirSync(folder).sort().map((name) => join(folder, name)).filter(isSkill) : [];
		if (here.length === 0) problems.push(`skills: there is no skill in ${folder}`);
		for (const path of here) if (!isForPeople(path)) found.add(path);
	}
	const skills = [...found];
	const names = skills.map(skillName);
	for (const name of new Set(names.filter((name, i) => names.indexOf(name) < i))) problems.push(`skills: two are called ${name}`);
	return { skills, problems };
}

/** Where the copy of a skill says what to do, for a harness that knows no plugins. */
export const skillFile = (runDir: string, path: string): string => join(runDir, RUN.skills, "skills", skillName(path), "SKILL.md");

/** Copies the skills into the run's folder, as a plugin: a run keeps the skills it began with. Null when there are none. */
export function packSkills(runDir: string, skills: readonly string[]): string | null {
	if (skills.length === 0) return null;
	const plugin = join(runDir, RUN.skills);
	mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
	writeFileSync(join(plugin, ".claude-plugin/plugin.json"), `${JSON.stringify({ name: PLUGIN, description: "The skills of this run", version: "1.0.0" })}\n`);
	for (const path of skills) cpSync(path, join(plugin, "skills", skillName(path)), { recursive: true, dereference: true });
	return plugin;
}
