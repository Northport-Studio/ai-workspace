/** DM39: a flow's script gets a login's cookies, never its password; bundles name logins by `lgn_` id only. */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { writeFlowBundle } from "./bundles.ts";
import { clearLogins, injectLogins, loginEnvName, looksSignedOut, type LoginSession } from "./logins.ts";

const PASSWORD = "hunter2-not-for-scripts";
const COOKIE = "sess-cookie-value-123";
const session: LoginSession = { cookies: [{ name: "sid", value: COOKIE, domain: "app.example.com", httpOnly: true }], username: "ops@example.com", password: PASSWORD };

let base: string;
beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-logins-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("login.inject", () => {
	it("the script sees the cookie and not the password, in a file only it may read", async () => {
		const runDir = join(base, "run");
		mkdirSync(runDir);
		const env = injectLogins(runDir, new Map([["lgn_abc123def", session]]));
		const path = env[loginEnvName("lgn_abc123def")]!;
		expect(Object.keys(env)).toEqual(["YARD_LOGIN_ABC123DEF"]);
		expect(path.startsWith(runDir)).toBe(true);
		expect(statSync(path).mode & 0o077).toBe(0);
		// What a script run with that environment reads.
		const proc = Bun.spawn(["sh", "-c", 'cat "$YARD_LOGIN_ABC123DEF"'], { env: { PATH: process.env.PATH ?? "", ...env }, stdout: "pipe" });
		const seen = await new Response(proc.stdout).text();
		expect(seen).toContain(COOKIE);
		expect(seen).not.toContain(PASSWORD);
		expect(seen).not.toContain("ops@example.com");
		clearLogins(runDir);
		expect(readdirSync(join(runDir, "logins"))).toEqual([]);
	});

	it("refuses anything but a login id as a file name", () => {
		expect(() => injectLogins(join(base, "run2"), new Map([["../etc/passwd", session]]))).toThrow();
	});

	it("the bundle and its state name only lgn_ ids (grep)", () => {
		const home = join(base, "home");
		mkdirSync(join(home, ".yard"), { recursive: true });
		writeFileSync(join(home, ".yard/layout.json"), '{"v":2}\n');
		forgetLayoutVersion(home);
		const flowYaml = "# yard/flow@1\nschema: yard/flow@1\nname: check\nsteps:\n  - id: open\n    type: browser\n    logins: [lgn_abc123def]\n";
		expect(writeFlowBundle(home, { slug: "check", flowYaml, state: { objectId: "obj_1", logins: ["lgn_abc123def"] } }).state).toBe("written");
		const dir = join(home, ".yard/automations/check.flow");
		const text = [readFileSync(join(dir, "flow.yaml"), "utf8"), readFileSync(join(dir, ".meta/state.json"), "utf8")].join("\n");
		expect(text).toContain("lgn_abc123def");
		expect(text).not.toContain(COOKIE);
		expect(text).not.toContain(PASSWORD);
		expect(existsSync(join(dir, "logins"))).toBe(false);
		forgetLayoutVersion(home);
	});
});

describe("expiry detection", () => {
	it("a 401 or a redirect to a sign-in page means signed out", () => {
		expect(looksSignedOut({ status: 401 })).toBe(true);
		expect(looksSignedOut({ status: 302, location: "/login?next=/dash", url: "https://app.example.com/dash" })).toBe(true);
		expect(looksSignedOut({ status: 303, location: "https://id.example.com/oauth2/authorize?x=1" })).toBe(true);
		expect(looksSignedOut({ status: 302, location: "https://app.example.com/welcome" }, "https://app.example.com/welcome")).toBe(true);
		expect(looksSignedOut({ status: 302, location: "/dashboard" })).toBe(false);
		expect(looksSignedOut({ status: 200 })).toBe(false);
		expect(looksSignedOut({ status: 403 })).toBe(false);
	});
});
