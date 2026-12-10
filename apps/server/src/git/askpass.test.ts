import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

/** `docker/box/askpass.sh`: what it answers for each prompt git can show it. */
const SCRIPT = fileURLToPath(new URL("../../../../docker/box/askpass.sh", import.meta.url));

function ask(prompt: string, env: Record<string, string> = {}): { out: string; code: number } {
	const res = Bun.spawnSync(["sh", SCRIPT, prompt], { env: { PATH: process.env.PATH ?? "", YARD_GIT_TOKEN: "ghs_token", YARD_GIT_HOST: "github.com", ...env } });
	return { out: res.stdout.toString(), code: res.exitCode };
}

describe("askpass.sh", () => {
	test("answers the expected host over https", () => {
		expect(ask("Username for 'https://github.com': ")).toEqual({ out: "x-access-token\n", code: 0 });
		expect(ask("Password for 'https://x-access-token@github.com': ")).toEqual({ out: "ghs_token\n", code: 0 });
		expect(ask("Username for 'https://github.com': ", { YARD_GIT_USERNAME: "alexkim" }).out).toBe("alexkim\n");
		expect(ask("Password for 'https://ghe.northport.dev:8443': ", { YARD_GIT_HOST: "ghe.northport.dev:8443" }).out).toBe("ghs_token\n");
	});

	test("prints nothing for any other host, scheme or prompt", () => {
		for (const prompt of [
			"Password for 'https://x-access-token@evil.example': ",
			"Password for 'https://github.com.evil.example': ",
			"Password for 'https://evil.example/github.com': ",
			"Password for 'https://github.com@evil.example': ",
			"Password for 'https://github.com:444': ",
			"Password for 'http://github.com': ",
			"Username for 'https://evil.example': ",
			"Password: ",
			"",
		]) {
			expect(ask(prompt)).toEqual({ out: "", code: 1 });
		}
	});

	test("prints nothing for a prompt that is not exactly https://<host> or https://<user>@<host> (fixtures)", () => {
		const prompts = readFileSync(fileURLToPath(new URL("__fixtures__/askpass-refused.txt", import.meta.url)), "utf8")
			.split("\n")
			.filter((line) => line && !line.startsWith("#"));
		expect(prompts.length).toBeGreaterThan(10);
		for (const prompt of prompts) expect({ prompt, ...ask(prompt) }).toEqual({ prompt, out: "", code: 1 });
	});

	test("refuses a host or username with characters a URL could hide something in", () => {
		expect(ask("Password for 'https://github.com': ", { YARD_GIT_HOST: "github.com/x" })).toEqual({ out: "", code: 1 });
		expect(ask("Password for 'https://a@b@github.com': ", { YARD_GIT_USERNAME: "a@b" })).toEqual({ out: "", code: 1 });
	});

	test("prints nothing when no host was set", () => {
		expect(ask("Password for 'https://github.com': ", { YARD_GIT_HOST: "" })).toEqual({ out: "", code: 1 });
	});
});
