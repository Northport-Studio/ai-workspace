import { describe, expect, test } from "bun:test";
import { BoxCliOp } from "./box-cli.ts";

describe("canvases.create", () => {
	test("takes a title, and optionally a doc and the heading to place it after", () => {
		expect(BoxCliOp.parse({ op: "canvases.create", title: "  Checkout flow " })).toEqual({ op: "canvases.create", title: "Checkout flow" });
		expect(BoxCliOp.parse({ op: "canvases.create", title: "Flow", doc: "Findings", after: "Evidence" })).toMatchObject({ doc: "Findings", after: "Evidence" });
	});

	test("refuses an empty or overlong title, and an empty doc or heading", () => {
		for (const bad of [{ title: "" }, { title: "   " }, { title: "x".repeat(81) }, { title: "Flow", doc: "" }, { title: "Flow", doc: "Findings", after: " " }]) {
			expect(BoxCliOp.safeParse({ op: "canvases.create", ...bad }).success).toBe(false);
		}
	});
});
