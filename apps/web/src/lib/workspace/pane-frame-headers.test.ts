// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* The static server the browser tests run against (apps/web/scripts/serve.ts) sends none of these headers, so only this test sees them. */
describe("the web host's frame headers", () => {
	const caddyfile = readFileSync(fileURLToPath(new URL("../../../../../deploy/Caddyfile.web", import.meta.url)), "utf8");

	test("let a pane show the app's own pages in a frame", () => {
		expect(caddyfile).toContain(`X-Frame-Options "SAMEORIGIN"`);
		expect(caddyfile).toContain("frame-ancestors 'self'");
	});

	test("name no other site that may frame the app, and refuse no frame of its own", () => {
		expect(caddyfile.match(/frame-ancestors [^;"]*/g)).toEqual(["frame-ancestors 'self'"]);
		expect(caddyfile.match(/X-Frame-Options "[^"]*"/g)).toEqual([`X-Frame-Options "SAMEORIGIN"`]);
	});
});
