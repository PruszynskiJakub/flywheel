/**
 * What of a Bash command line is shell, for the guard. Two things are not:
 * - the body of a heredoc: input to a command (a script for `python3 -`, text for `cat`), not shell,
 *   unless the heredoc feeds a shell, in which case it is a script of its own;
 * - the inside of a quoted string: an argument, not a redirection or a command separator.
 * And variables the guard can know are expanded, so `R=$FLYWHEEL_RUN_DIR; echo x > $R/log` is a write
 * into the run dir, not into a folder literally named `$R`.
 *
 * Quoted strings are masked with sentinels before the line is split and scanned for redirections, then
 * put back for parsing arguments. A double-quoted string holding `$(` or a backtick is left as is: its
 * command substitution is shell.
 */

const SENTINEL = /\u0001(\d+)\u0001/g;

export interface CommandLine {
	/** The line with heredoc bodies removed and quoted strings masked. */
	readonly masked: string;
	/** Puts the quoted strings back into (a piece of) the masked line. */
	readonly restore: (text: string) => string;
	/** If `text` is exactly one masked string, its content without the quotes. */
	readonly quotedContent: (text: string) => string | null;
	/** Heredoc bodies fed to a shell (`bash <<EOF`): scripts to guard on their own. */
	readonly shellScripts: readonly string[];
}

export const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);

/** Heredoc bodies removed; those fed to a shell are returned as scripts. */
function withoutHeredocs(command: string): { text: string; scripts: string[] } {
	const lines = command.split("\n");
	const out: string[] = [];
	const scripts: string[] = [];
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] as string;
		out.push(line);
		const m = /<<(-?)\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\2/.exec(line);
		if (!m) continue;
		const strip = m[1] === "-";
		const tag = m[3] as string;
		const body: string[] = [];
		let j = i + 1;
		for (; j < lines.length; j++) {
			const l = lines[j] as string;
			if ((strip ? l.replace(/^\t+/, "") : l) === tag) break;
			body.push(l);
		}
		const before = line.slice(0, m.index).trim().split(/\s+/);
		const word = (before.find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) && w !== "env" && w !== "sudo") ?? "").split("/").at(-1) ?? "";
		if (SHELLS.has(word) && !before.includes("-c")) scripts.push(body.join("\n"));
		i = j; // the terminator line is dropped too
	}
	return { text: out.join("\n"), scripts };
}

export function parseCommandLine(command: string): CommandLine {
	const { text, scripts } = withoutHeredocs(command);
	const quoted: string[] = [];
	let masked = "";
	for (let i = 0; i < text.length; i++) {
		const ch = text[i] as string;
		if (ch === "\\" && i + 1 < text.length) {
			// At the end of a line it only says that the command goes on: a shell drops both.
			if (text[i + 1] !== "\n") masked += ch + text[i + 1];
			i++;
			continue;
		}
		if (ch !== "'" && ch !== '"') {
			masked += ch;
			continue;
		}
		let j = i + 1;
		if (ch === "'") while (j < text.length && text[j] !== "'") j++;
		else
			while (j < text.length && text[j] !== '"') {
				if (text[j] === "\\") j++;
				j++;
			}
		if (j >= text.length) {
			// unterminated: leave the rest as it is
			masked += text.slice(i);
			break;
		}
		const whole = text.slice(i, j + 1);
		if (ch === '"' && (whole.includes("$(") || whole.includes("`"))) masked += whole;
		else {
			masked += `\u0001${quoted.length}\u0001`;
			quoted.push(whole);
		}
		i = j;
	}
	const restore = (s: string): string => s.replace(SENTINEL, (_, n: string) => quoted[Number(n)] ?? "");
	const quotedContent = (s: string): string | null => {
		const m = /^\u0001(\d+)\u0001$/.exec(s);
		const q = m ? quoted[Number(m[1])] : undefined;
		return q === undefined ? null : q.slice(1, -1);
	};
	return { masked, restore, quotedContent, shellScripts: scripts };
}

const VAR = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g;

/** `$NAME` and `${NAME}` replaced by known values; unknown ones are left as they are. */
export function expandVars(text: string, vars: ReadonlyMap<string, string>): string {
	return text.replace(VAR, (whole, braced: string | undefined, bare: string | undefined) => vars.get((braced ?? bare) as string) ?? whole);
}

/** Still holds a variable or substitution the guard could not resolve. */
export const unresolved = (text: string): boolean => /\$[A-Za-z_{(]/.test(text) || text.includes("`");

/**
 * Records `NAME=value` and `export NAME=value` (a segment of nothing but assignments) into `vars`.
 * A value the guard cannot resolve removes the name, so a later `$NAME` stays unresolved.
 */
export function noteAssignments(words: readonly string[], vars: Map<string, string>): boolean {
	const list = words[0] === "export" || words[0] === "declare" || words[0] === "local" ? words.slice(1).filter((w) => !w.startsWith("-")) : words;
	if (list.length === 0 || !list.every((w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w))) return false;
	for (const w of list) {
		const eq = w.indexOf("=");
		const name = w.slice(0, eq);
		const raw = w.slice(eq + 1);
		const value = /^'.*'$/s.test(raw) ? raw.slice(1, -1) : expandVars(/^".*"$/s.test(raw) ? raw.slice(1, -1) : raw, vars);
		if (unresolved(value)) vars.delete(name);
		else vars.set(name, value);
	}
	return true;
}
