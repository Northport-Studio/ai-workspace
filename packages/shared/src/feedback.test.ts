import { describe, expect, test } from "bun:test";
import { feedbackRequestsText, feedbackRequestText } from "./feedback.ts";

const entry = (title: string, body = "") => ({ title, body, name: null, email: null, kind: "feature" as const, page: null });

describe("a request made from several feedback entries", () => {
	test("one entry reads as it does alone; several are counted and numbered in order", () => {
		const one = entry("Dark mode", "For the editor.");
		expect(feedbackRequestsText([one])).toBe(feedbackRequestText(one));
		expect(feedbackRequestsText([one, entry("Export as zip")])).toBe("2 feedback entries, to handle together.\n\n1. Dark mode\n\nFor the editor.\n\nFeedback, idea.\n\n2. Export as zip\n\nFeedback, idea.");
	});

	test("with a limit the long texts are shortened, the short one and every title stay", () => {
		const text = feedbackRequestsText([entry("First", "a".repeat(3000)), entry("Second", "Short."), entry("Third", "b".repeat(3000))], 2000);
		expect(text.length).toBeLessThanOrEqual(2000);
		expect(text.length).toBeGreaterThan(1900);
		for (const kept of ["1. First", "2. Second\n\nShort.", "3. Third", "a…", "b…"]) expect(text).toContain(kept);
	});
});
