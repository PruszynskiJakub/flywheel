import { expect, test } from "bun:test";
import { OWN, ownSecrets, secretsIn, withoutSecrets } from "../src/secrets.ts";

/** Put together here, so that no scanner takes this file for a leak. */
const mixed = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
const real: Record<string, string> = {
	"a GitHub token": `gho_${mixed}`,
	"a GitLab token": `glpat-${mixed.slice(0, 20)}`,
	"an Anthropic key": `sk-ant-api03-${mixed}`,
	"an OpenAI key": `sk-proj-${mixed}`,
	"an AWS key": `AKIA${"Q7W2E9R4T8Y1U3I5"}`,
	"a Slack token": `xoxb-${mixed}`,
	"a private key": `-----BEGIN RSA ${"PRIVATE"} KEY-----\n${mixed}${mixed}`,
};

test("known tokens are found, and told by their kind only", () => {
	for (const [kind, token] of Object.entries(real)) {
		expect(secretsIn(`x = "${token}"`)).toEqual([kind]);
		expect(withoutSecrets(`see ${token}.`)).toContain(`[${kind}, taken out]`);
		expect(withoutSecrets(`see ${token}.`)).not.toContain(token);
	}
});

test("samples, and code about tokens, are not", () => {
	for (const text of ["AKIAIOSFODNN7EXAMPLE", `ghp_${"x".repeat(36)}`, "sk-ant-xxxxxxxxxxxxxxxxxxxxxxxxxxxx", 'if (pem.startsWith("-----BEGIN PRIVATE KEY-----")) read(pem)', "/gh[pousr]_[A-Za-z0-9]{36,}/", "a sha: 1f810ef84cb502cf69404bafe72ee68291208cdc"]) expect(secretsIn(text)).toEqual([]);
});

test("this machine's own tokens have no shape, and are asked for once", async () => {
	const asked: string[] = [];
	const own = ownSecrets(
		async ({ argv }) => {
			asked.push(argv.join(" "));
			return { code: argv[0] === "gh" ? 0 : 1, stdout: "0123456789abcdef0123\n", stderr: "", timedOut: false };
		},
		{ hosts: ["git.acme.test"] },
		{ API_TOKEN: "correct-horse-battery", SHORT_TOKEN: "abc", TOKEN_PATH: "/a/long/enough/path", KEY_SECRET: "/a/long/enough/path" },
	);
	expect(await own()).toEqual(["correct-horse-battery", "0123456789abcdef0123"]);
	await own();
	expect(asked).toEqual(["gh auth token", "glab config get token --host git.acme.test"]);
	expect(secretsIn("key=0123456789abcdef0123", await own())).toEqual([OWN]);
});
