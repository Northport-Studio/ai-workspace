// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { loginExpiry, sessionOf } from "./login-session.ts";

const form = { id: "lgn_a", username: "", password: "", cookies: "" };
const NOW = Date.parse("2026-12-31T12:00:00Z");

describe("sessionOf", () => {
	test("needs a password or cookies", () => {
		expect(sessionOf(form)).toEqual({ error: "Enter the password, or paste the cookies of a signed-in browser." });
	});

	test("a password alone is a session the runner signs in with", () => {
		const got = sessionOf({ ...form, username: " ops@x.dev ", password: "pw" });
		expect(got).toEqual({ json: JSON.stringify({ cookies: [], username: "ops@x.dev", password: "pw" }), expiresAt: null });
	});

	test("a storage state keeps its origins; the soonest cookie is when it runs out", () => {
		const state = { cookies: [{ name: "a", expires: 1_800_000_000 }, { name: "b", expires: 1_790_000_000 }, { name: "s", expires: -1 }], origins: [{ origin: "https://x.dev", localStorage: [] }] };
		const got = sessionOf({ ...form, cookies: JSON.stringify(state) });
		expect(got).toEqual({ json: JSON.stringify(state), expiresAt: new Date(1_790_000_000_000).toISOString() });
	});

	test("a bare cookie array, and bad JSON", () => {
		expect("json" in sessionOf({ ...form, cookies: '[{"name":"a"}]' })).toBe(true);
		expect(sessionOf({ ...form, cookies: "{nope" })).toHaveProperty("error");
		expect(sessionOf({ ...form, cookies: '{"x":1}' })).toEqual({ error: "The cookies need a `cookies` list." });
	});
});

describe("loginExpiry", () => {
	const at = (ms: number) => new Date(NOW + ms).toISOString();
	test("days left, soon, expired, never signed in", () => {
		expect(loginExpiry({ state: "ok", hasSession: true, expiresAt: at(29.5 * 86_400_000) }, NOW)).toEqual({ text: "29 days left", tone: "default" });
		expect(loginExpiry({ state: "ok", hasSession: true, expiresAt: at(2.2 * 86_400_000) }, NOW)).toEqual({ text: "2 days left", tone: "warning" });
		expect(loginExpiry({ state: "ok", hasSession: true, expiresAt: at(3 * 3_600_000) }, NOW)).toEqual({ text: "3 h left", tone: "warning" });
		expect(loginExpiry({ state: "expired", hasSession: true, expiresAt: at(-12 * 60_000) }, NOW)).toEqual({ text: "expired 12 min ago", tone: "danger" });
		expect(loginExpiry({ state: "needs_login", hasSession: false, expiresAt: null }, NOW)).toEqual({ text: "needs a sign-in", tone: "danger" });
		expect(loginExpiry({ state: "ok", hasSession: true, expiresAt: null }, NOW)).toEqual({ text: "signed in", tone: "default" });
	});
});
