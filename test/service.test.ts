import { expect, test } from "bun:test";
import { launchdFile, SERVICE } from "../src/service.ts";

test.if(process.platform === "darwin")("the launchd file is one that macOS reads, whatever is in the paths", () => {
	const file = launchdFile({ argv: ["/bin/bun", "/a & b/<cli>.ts", "watch"], home: "/h & me", path: "/x:/y" });
	const { stdout, exitCode } = Bun.spawnSync(["plutil", "-convert", "json", "-o", "-", "-"], { stdin: Buffer.from(file) });
	expect(exitCode).toBe(0);
	expect(JSON.parse(stdout.toString())).toMatchObject({
		Label: SERVICE,
		ProgramArguments: ["/bin/bun", "/a & b/<cli>.ts", "watch"],
		EnvironmentVariables: { PATH: "/x:/y", FLYWHEEL_HOME: "/h & me" },
		KeepAlive: true,
		AbandonProcessGroup: true,
		StandardErrorPath: "/h & me/service.err",
	});
});
