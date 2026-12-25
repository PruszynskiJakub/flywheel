/** Reads YAML that a person wrote, and gathers everything that is wrong with it instead of the first thing. */
export type Checked<T> = { readonly ok: T } | { readonly problems: readonly string[] };

export type Fields = Readonly<Record<string, unknown>>;
export const isMap = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const missing = (value: unknown): value is undefined | null => value === undefined || value === null;

export class Shape {
	readonly problems: string[] = [];

	/** A map with only these keys. `retired` ones are let through and ignored, so that older files still load. */
	map(value: unknown, where: string, keys: readonly string[] | null, retired: readonly string[] = []): Fields {
		if (missing(value)) return {};
		if (!isMap(value)) {
			this.problems.push(`${where} must be a map`);
			return {};
		}
		for (const key of Object.keys(value)) if (keys && !keys.includes(key) && !retired.includes(key)) this.problems.push(`${where} has an unknown key "${key}" (known: ${keys.join(", ")})`);
		return value;
	}
	text(value: unknown, where: string, fallback?: string): string {
		if (missing(value) && fallback !== undefined) return fallback;
		if (isText(value)) return value.trim();
		this.problems.push(`${where} must be a text`);
		return fallback ?? "";
	}
	oneOf<T extends string>(value: unknown, where: string, options: readonly T[], fallback: T): T {
		if (missing(value)) return fallback;
		if (options.includes(value as T)) return value as T;
		this.problems.push(`${where} must be one of ${options.join(", ")}`);
		return fallback;
	}
	count(value: unknown, where: string, fallback: number, least = 1): number {
		if (missing(value)) return fallback;
		if (Number.isInteger(value) && (value as number) >= least) return value as number;
		this.problems.push(`${where} must be a whole number, ${least} or more`);
		return fallback;
	}
	flag(value: unknown, where: string, fallback: boolean): boolean {
		if (missing(value)) return fallback;
		if (typeof value !== "boolean") this.problems.push(`${where} must be true or false`);
		return value === true;
	}
	texts(value: unknown, where: string): readonly string[] {
		if (missing(value)) return [];
		if (Array.isArray(value) && value.every(isText)) return value;
		this.problems.push(`${where} must be a list of texts`);
		return [];
	}
	done<T>(value: T): Checked<T> {
		return this.problems.length > 0 ? { problems: this.problems } : { ok: value };
	}
}

export function parseYaml(text: string): Checked<unknown> {
	try {
		return { ok: Bun.YAML.parse(text) };
	} catch (error) {
		return { problems: [`it is not valid YAML: ${error instanceof Error ? error.message : String(error)}`] };
	}
}
