import { describe, expect, test } from "bun:test";
import { dropStateOf, dropZoneAttrs, dropZoneOf } from "./zones.ts";

function fakeEl(attrs: Record<string, string>) {
	const el = {
		getAttribute: (name: string) => attrs[name] ?? null,
		getBoundingClientRect: () => ({ left: 1, top: 2, width: 30, height: 40 }),
		closest: (selector: string) => (selector.includes("data-drop-kind") && attrs["data-drop-kind"] ? el : null),
	};
	return el;
}

describe("drop zones", () => {
	test("an element with a zone's attributes is found from inside it", () => {
		const hit = dropZoneOf(fakeEl(dropZoneAttrs("link", "item:ENG-1", "ENG-1")));
		expect(hit).toEqual({ kind: "link", targetId: "item:ENG-1", label: "ENG-1", rect: { left: 1, top: 2, width: 30, height: 40 } });
	});

	test("nothing outside a zone, and nothing for what is not an element", () => {
		expect(dropZoneOf(fakeEl({}))).toBeNull();
		expect(dropZoneOf(null)).toBeNull();
		expect(dropZoneOf({})).toBeNull();
	});

	test("a zone's look follows the drag", () => {
		const zone = { kind: "link", targetId: "a" };
		expect(dropStateOf(zone, { armed: false, over: null })).toBe("idle");
		expect(dropStateOf(zone, { armed: true, over: null })).toBe("armed");
		expect(dropStateOf(zone, { armed: true, over: { kind: "link", targetId: "a" } })).toBe("over");
		expect(dropStateOf(zone, { armed: true, over: { kind: "link", targetId: "a", refusal: "no" } })).toBe("reject");
		expect(dropStateOf(zone, { armed: true, over: { kind: "link", targetId: "b" } })).toBe("armed");
	});
});
