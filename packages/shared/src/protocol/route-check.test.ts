import { describe, expect, test } from "bun:test";
import { diagnoseRoute, sampleHost } from "./route-check.ts";

const ok = { status: 200, body: '{"yard":"runner","nonce":null}' };

describe("diagnoseRoute", () => {
	test("each cause maps to its own message with one fix", () => {
		expect(diagnoseRoute("a.test", { addresses: [], response: { error: "x" } })).toMatchObject({ cause: "dns", ok: false });
		expect(diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: { error: "ECONNREFUSED" } })).toMatchObject({ cause: "unreachable" });
		expect(diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: { error: "unable to verify the first certificate" } })).toMatchObject({ cause: "certificate" });
		expect(diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: { status: 404, body: "404 page not found" } })).toMatchObject({ cause: "no-router" });
		expect(diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: { status: 502, body: "Bad Gateway" } })).toMatchObject({ cause: "upstream" });
		expect(diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: { status: 200, body: "<html>other site" } })).toMatchObject({ cause: "wrong-target" });
		const good = diagnoseRoute("a.test", { addresses: ["1.2.3.4"], response: ok });
		expect(good).toMatchObject({ cause: "ok", ok: true, fix: null });
		for (const cause of ["dns", "certificate", "no-router", "upstream"] as const) {
			const d = diagnoseRoute("a.test", cause === "dns" ? { addresses: [], response: { error: "" } } : { addresses: ["1.1.1.1"], response: cause === "certificate" ? { error: "SSL altname" } : cause === "no-router" ? { status: 404, body: "404 page not found" } : { status: 503, body: "" } });
			expect(d.fix).toBeString();
		}
	});
	test("a sample host is under the domain", () => {
		expect(sampleHost("apps.example.com")).toMatch(/^doctor-[0-9a-z]{6}\.apps\.example\.com$/);
	});
});
