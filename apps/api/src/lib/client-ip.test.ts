import { describe, expect, test } from "bun:test";
import { forwardedClient } from "./client-ip.ts";

describe("forwardedClient", () => {
	test("a leading entry the client wrote itself never becomes the key", () => {
		// One trusted proxy appended the real address after what the client sent.
		expect(forwardedClient("1.2.3.4, 203.0.113.9")).toBe("203.0.113.9");
		expect(forwardedClient("9.9.9.9, 1.1.1.1, 203.0.113.9")).toBe("203.0.113.9");
		expect(forwardedClient("203.0.113.9")).toBe("203.0.113.9");
	});

	test("with two trusted proxies, the second entry from the right", () => {
		expect(forwardedClient("6.6.6.6, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
		expect(forwardedClient("10.0.0.2", 2)).toBeUndefined();
		expect(forwardedClient(null)).toBeUndefined();
	});
});
