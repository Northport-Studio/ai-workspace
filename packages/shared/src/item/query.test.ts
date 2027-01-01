import { describe, expect, test } from "bun:test";
import { decodeCursor, encodeCursor, formatFilter, itemFilter, parseFilter } from "./query.ts";

describe("filter tokens", () => {
	test("tokens, negation, lists and quoted text", () => {
		const p = parseFilter('status:needs_you,queued -kind:goal "bulk select" assignee:me');
		expect(p.tokens).toEqual([
			{ field: "status", values: ["needs_you", "queued"], negate: false },
			{ field: "kind", values: ["goal"], negate: true },
			{ field: "assignee", values: ["me"], negate: false },
		]);
		expect(p.text).toBe("bulk select");
		expect(parseFilter(formatFilter(p))).toEqual(p);
	});

	test("checked item filter: me, invalid values reported", () => {
		const f = itemFilter("status:needs_you,nope assignee:me priority:high due:today is:deleted colour:red", "usr_me");
		expect(f.status.in).toEqual(["needs_you"]);
		expect(f.assignee.in).toEqual(["usr_me"]);
		expect(f.priority.in).toEqual(["high"]);
		expect(f.due).toEqual(["today"]);
		expect(f.is).toEqual(["deleted"]);
		expect(f.invalid).toEqual(["status:nope", "colour:red"]);
	});

	test("label tokens take names or ids, and their negation", () => {
		const f = itemFilter('label:bug,"needs design" -label:lbl_old', null);
		expect(f.label.in).toEqual(["bug", "needs design"]);
		expect(f.label.not).toEqual(["lbl_old"]);
		expect(f.invalid).toEqual([]);
	});

	test("empty input", () => {
		expect(parseFilter("")).toEqual({ tokens: [], text: "" });
		expect(itemFilter(undefined, null).invalid).toEqual([]);
	});

	test("cursors round-trip and junk reads as none", () => {
		expect(decodeCursor(encodeCursor("2026-01-01T00:00:00Z", "itm_a"))).toEqual({ sortValue: "2026-01-01T00:00:00Z", id: "itm_a" });
		expect(decodeCursor(encodeCursor(5, "itm_b"))).toEqual({ sortValue: 5, id: "itm_b" });
		expect(decodeCursor("%%%")).toBeNull();
	});
});
