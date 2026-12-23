import { describe, expect, test } from "bun:test";
import { expandVars, noteAssignments, parseCommandLine, unresolved } from "../../src/agent/command-line.ts";

describe("parseCommandLine", () => {
	test("quoted strings are masked and put back", () => {
		const line = parseCommandLine(`node -e 'x.forEach(e => e.click()); a > b' && echo "a; b" > out.log`);
		expect(line.masked).not.toContain("=>");
		expect(line.masked).not.toContain("a; b");
		expect(line.masked).toContain("> out.log");
		expect(line.restore(line.masked)).toBe(`node -e 'x.forEach(e => e.click()); a > b' && echo "a; b" > out.log`);
	});

	test("a quoted redirect target can be read back without its quotes", () => {
		const line = parseCommandLine(`echo hi > "my file.txt"`);
		const target = /> (\S+)$/.exec(line.masked)?.[1] as string;
		expect(line.quotedContent(target)).toBe("my file.txt");
	});

	test("a double-quoted command substitution stays shell", () => {
		const line = parseCommandLine(`echo "$(rm -rf src)" > x`);
		expect(line.masked).toContain("$(rm -rf src)");
	});

	test("heredoc bodies are not shell; the line that opens one is", () => {
		const line = parseCommandLine("cat > $R/probe.mjs <<'EOF'\nconst a = b => c > d;\nEOF\necho done > $R/log");
		expect(line.masked).toContain("cat > $R/probe.mjs <<");
		expect(line.masked).not.toContain("c > d");
		expect(line.masked).toContain("echo done > $R/log");
		expect(line.shellScripts).toEqual([]);
	});

	test("a heredoc fed to a shell is a script of its own", () => {
		const line = parseCommandLine("bash <<EOF\necho x > src/a.ts\nEOF");
		expect(line.shellScripts).toEqual(["echo x > src/a.ts"]);
		expect(parseCommandLine("python3 - <<'PY'\nopen('x','w')\nPY").shellScripts).toEqual([]);
	});

	test("<<- strips leading tabs from the terminator", () => {
		expect(parseCommandLine("cat <<-EOF\n\tbody > x\n\tEOF\nls").masked).toBe("cat <<-EOF\nls");
	});
});

describe("variables", () => {
	test("assignments and exports are noted, expanded in later values", () => {
		const vars = new Map([["FLYWHEEL_RUN_DIR", "/run"]]);
		expect(noteAssignments(["R=$FLYWHEEL_RUN_DIR"], vars)).toBe(true);
		expect(noteAssignments(["export", 'S="${R}/copy"'], vars)).toBe(true);
		expect(noteAssignments(["T='$R'"], vars)).toBe(true);
		expect(vars.get("R")).toBe("/run");
		expect(vars.get("S")).toBe("/run/copy");
		expect(vars.has("T")).toBe(false); // a literal "$" stays unresolved: the guard does not guess
		expect(expandVars("$S/api.log ${R}/x $UNKNOWN/y", vars)).toBe("/run/copy/api.log /run/x $UNKNOWN/y");
	});

	test("a command with a prefix assignment is not an assignment segment", () => {
		expect(noteAssignments(["DB=/x", "uv", "run", "pytest"], new Map())).toBe(false);
	});

	test("a value that cannot be resolved forgets the name", () => {
		const vars = new Map([["D", "/old"]]);
		noteAssignments(["D=$(mktemp -d)"], vars);
		expect(vars.has("D")).toBe(false);
		expect(unresolved(expandVars("$D/x", vars))).toBe(true);
		expect(unresolved("/run/x")).toBe(false);
	});
});
