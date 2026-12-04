import { describe, expect, test } from "bun:test";
import { fitsLinkFrame, LINK_MAX_FRAME_BYTES } from "./link.ts";

describe("fitsLinkFrame", () => {
	test("counts UTF-8 bytes, not characters", () => {
		expect(fitsLinkFrame("x".repeat(LINK_MAX_FRAME_BYTES))).toBe(true);
		expect(fitsLinkFrame("x".repeat(LINK_MAX_FRAME_BYTES + 1))).toBe(false);
		// Three bytes each: a third of the limit fits, one more character does not.
		const third = Math.floor(LINK_MAX_FRAME_BYTES / 3);
		expect(fitsLinkFrame("€".repeat(third))).toBe(true);
		expect(fitsLinkFrame("€".repeat(third + 1))).toBe(false);
	});

	test("a base64 file answer: 10 MB fits, 13 MB does not", () => {
		const base64 = (bytes: number) => "A".repeat(Math.ceil(bytes / 3) * 4);
		expect(fitsLinkFrame(base64(10 * 1024 * 1024))).toBe(true);
		expect(fitsLinkFrame(base64(13 * 1024 * 1024))).toBe(false);
	});
});
