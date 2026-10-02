import { expect, test } from "bun:test";
import { redact } from "./redact.ts";

test("credentials are removed from stored agent output", () => {
	expect(redact("token ghp_abcdefghijklmnopqrstuvwx1234 ok")).toBe("token [redacted] ok");
	expect(redact("https://x-access-token:ghs_secretsecretsecret12@github.com/a/b.git")).toBe("https://[redacted]@github.com/a/b.git");
	expect(redact("key sk-ant-api03-abcdefghijklmnopqrstuv end")).toBe("key [redacted] end");
	expect(redact("my secret is hunter2hunter2", ["hunter2hunter2"])).toBe("my secret is [redacted]");
	expect(redact("nothing to hide: sk-short")).toBe("nothing to hide: sk-short");
});
