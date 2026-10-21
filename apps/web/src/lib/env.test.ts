// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { apiUrl } from "./env.ts";

describe("apiUrl", () => {
	test("an absolute URL is kept, without its trailing slash", () => {
		expect(apiUrl("https://api.example.com/", "https://web.example.com")).toBe("https://api.example.com");
	});

	test("a path is on the page's own origin, so WebSockets get a full address too", () => {
		expect(apiUrl("/api", "https://web-ws.example.com")).toBe("https://web-ws.example.com/api");
		expect(apiUrl("/api/", "http://localhost:5173")).toBe("http://localhost:5173/api");
	});

	test("a path with no page around it is left as it is", () => {
		expect(apiUrl("/api", undefined)).toBe("/api");
	});
});
