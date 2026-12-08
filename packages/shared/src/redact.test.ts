import { describe, expect, test } from "bun:test";
import { redact, redactEvidence, redactSecrets, redactText, redactValue } from "./redact.ts";

describe("redact", () => {
	test("token shapes and known values", () => {
		expect(redact("token ghp_abcdefghijklmnopqrstuvwx1234 ok")).toBe("token [redacted] ok");
		expect(redact("https://x-access-token:ghs_secretsecretsecret12@github.com/a/b.git")).toBe("https://[redacted]@github.com/a/b.git");
		expect(redact("key sk-ant-api03-abcdefghijklmnopqrstuv end")).toBe("key [redacted] end");
		expect(redact("my secret is hunter2hunter2", ["hunter2hunter2"])).toBe("my secret is [redacted]");
		expect(redact("nothing to hide: sk-short", ["short"])).toBe("nothing to hide: sk-short");
	});

	test("credentials in any URL keep the scheme", () => {
		expect(redact("clone https://alice:pw@example.com/r.git")).toBe("clone https://[redacted]@example.com/r.git");
	});
});

test("redactValue masks secret-named fields and strings", () => {
	expect(redactValue({ apiKey: "x", "private-key": "y", nested: { note: "ghp_abcdefghijklmnopqrstuvwx1234" }, n: 1 })).toEqual({ apiKey: "[redacted]", "private-key": "[redacted]", nested: { note: "[redacted]" }, n: 1 });
});

test("redactSecrets masks shorter prefixes and bearer tokens", () => {
	expect(redactSecrets("Authorization: Bearer yard_0123456789abcdef and ghs_abcdefghijklmnop")).toBe("Authorization: [redacted] and [redacted]");
});

describe("evidence", () => {
	test("keys, patterns and known values, as written and URL-encoded", () => {
		const out = JSON.stringify(redactEvidence({ Authorization: "Bearer abc", body: "api_key=xyz", nested: { password: "p", safe: "ok" }, cipher: "enc:v1:secret" }));
		expect(out).not.toMatch(/abc|xyz|secret"|"p"/);
		expect(out).toContain('"safe":"ok"');
		expect(JSON.stringify(redactEvidence({ url: "https://x.dev/?q=a%20b%2Fc" }, ["a b/c"]))).not.toContain("a%20b%2Fc");
	});

	test("text keeps the prefix and masks token shapes too", () => {
		expect(redactText("token: abc and s3cr3t", ["s3cr3t"])).toBe("token: [REDACTED] and [REDACTED]");
		expect(redactText("see ghp_abcdefghijklmnopqrstuvwx1234")).toBe("see [REDACTED]");
	});
});
