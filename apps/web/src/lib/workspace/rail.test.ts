// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { railHref, railPlaceOf } from "./rail.ts";

describe("railPlaceOf", () => {
	test("each page belongs to its place", () => {
		expect(railPlaceOf("home")).toBe("home");
		expect(railPlaceOf("start")).toBe("home");
		expect(railPlaceOf("projects")).toBe("work");
		expect(railPlaceOf("project")).toBe("work");
		for (const place of ["docs", "prototypes", "canvases", "prototype", "uploads", "sheet"] as const) expect(railPlaceOf(place)).toBe("library");
		for (const place of ["monitors", "insights", "apps"] as const) expect(railPlaceOf(place)).toBe("live");
		expect(railPlaceOf("chats")).toBe("chats");
		expect(railPlaceOf("files")).toBe("files");
		expect(railPlaceOf("feedback")).toBe("feedback");
	});

	test("a goal's page is the Library; Repositories and other pages are no place", () => {
		expect(railPlaceOf("other", true)).toBe("library");
		expect(railPlaceOf("other")).toBeNull();
		expect(railPlaceOf("repos")).toBeNull();
	});
});

test("railHref goes to each place's own page", () => {
	expect(railHref("/o/w/ws", "work")).toBe("/o/w/ws/projects");
	expect(railHref("/o/w/ws", "library")).toBe("/o/w/ws/docs");
	expect(railHref("/o/w/ws", "live")).toBe("/o/w/ws/monitors");
});
