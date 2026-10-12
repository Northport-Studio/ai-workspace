/**
 * Names on the public edge (docs/hosting.md, Names): one DNS label of at most 63 characters, so the single wildcard
 * certificate covers them, and never one a visitor could mistake for Yard's own or a brand's sign-in page.
 */
import { describe, expect, test } from "bun:test";
import { edgeSignature, fillSealed, isSealedToken, maskSealed, sealedToken, validEdgeLabel } from "./hosting.ts";

describe("edge labels", () => {
	test("one DNS label of 1 to 63 lower-case letters, digits and single dashes", () => {
		for (const ok of ["web-k3j2m1x9", "a", "api-docs-x7", "web-atlas-northport", "x".repeat(63)]) expect([ok, validEdgeLabel(ok)]).toEqual([ok, true]);
		for (const bad of ["", "x".repeat(64), "web.k3j2", "Web-k3j2", "-web", "web-", "web--x", "web_x", "wéb"]) expect([bad, validEdgeLabel(bad)]).toEqual([bad, false]);
	});

	test("reserved names and brands are refused, as the whole label or (brands) any part of it", () => {
		for (const bad of ["www", "api", "admin", "login", "edge", "yard", "paypal-login", "secure-github-x7", "my-google-app"]) expect([bad, validEdgeLabel(bad)]).toEqual([bad, false]);
		// An app called `api` still gets a name: only the bare word is reserved.
		expect(validEdgeLabel("api-k3j2m1x9")).toBe(true);
	});
});

describe("the edge's signature", () => {
	test("covers time, host, method and path; the host's case does not matter", async () => {
		const key = Buffer.from("k".repeat(32)).toString("base64");
		const a = await edgeSignature(key, 1700000000, "Web-X.yrd.sh", "get", "/a?b=1");
		expect(a).toBe(await edgeSignature(key, 1700000000, "web-x.yrd.sh", "GET", "/a?b=1"));
		expect(a.startsWith("1700000000.")).toBe(true);
		for (const other of [edgeSignature(key, 1700000001, "web-x.yrd.sh", "GET", "/a?b=1"), edgeSignature(key, 1700000000, "web-y.yrd.sh", "GET", "/a?b=1"), edgeSignature(key, 1700000000, "web-x.yrd.sh", "POST", "/a?b=1"), edgeSignature(key, 1700000000, "web-x.yrd.sh", "GET", "/a?b=2")]) expect(await other).not.toBe(a);
	});
});

describe("sealed tokens in app env", () => {
	test("a token is filled with its opened value; #password is the URL-encoded password of sealed credentials", () => {
		const opened = new Map([
			["env:aen_1", "sk-live"],
			["db:hdc_1", JSON.stringify({ user: "app", password: "p@ss/word", database: "app" })],
		]);
		expect(fillSealed(`Bearer ${sealedToken("env:aen_1")}`, opened)).toBe("Bearer sk-live");
		expect(fillSealed(`postgres://app:${sealedToken("db:hdc_1", "password")}@db:5432/app`, opened)).toBe("postgres://app:p%40ss%2Fword@db:5432/app");
		expect(isSealedToken(sealedToken("db:hdc_1", "password"))).toBe(true);
		expect(() => fillSealed(sealedToken("env:missing"), opened)).toThrow();
	});

	test("masked, a token shows as •••", () => {
		expect(maskSealed(`a ${sealedToken("env:aen_1")} b`)).toBe("a ••• b");
	});
});
