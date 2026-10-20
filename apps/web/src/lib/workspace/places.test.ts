// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { placeOf } from "./places.ts";

const base = "/acme/w/main";

describe("placeOf", () => {
	test("the section overview pages are places of their own", () => {
		expect(placeOf(`${base}/docs`, base)).toBe("docs");
		expect(placeOf(`${base}/prototypes`, base)).toBe("prototypes");
		expect(placeOf(`${base}/investigate`, base)).toBe("other");
		expect(placeOf(`${base}/projects`, base)).toBe("projects");
	});

	test("Files is a page, a prototype's own page is not the Prototypes overview", () => {
		expect(placeOf(`${base}/files`, base)).toBe("files");
		expect(placeOf(`${base}/prototypes/blk1`, base)).toBe("prototype");
		expect(placeOf(`${base}/prototypes`, base)).toBe("prototypes");
		expect(placeOf(`${base}/uploads`, base)).toBe("uploads");
		// The old addresses redirect, and read as the places they redirect to.
		expect(placeOf(`${base}/b/board1/prototypes/blk1`, base)).toBe("prototype");
		expect(placeOf(`${base}/b/board1/uploads`, base)).toBe("uploads");
	});

	test("the bare address is a sheet: a doc or canvas", () => {
		expect(placeOf(base, base)).toBe("sheet");
		expect(placeOf(`${base}/c/slug`, base)).toBe("project");
	});
});
