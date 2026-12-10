// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { placeOf } from "./places.ts";

const base = "/acme/w/main";

describe("placeOf", () => {
	test("the section overview pages and Files are places of their own; a prototype's own page is not the Prototypes overview", () => {
		expect(placeOf(`${base}/investigate`, base)).toBe("other");
		expect(placeOf(`${base}/projects`, base)).toBe("projects");
		expect(placeOf(`${base}/canvases`, base)).toBe("other");
		expect(placeOf(`${base}/running`, base)).toBe("running");
		expect(placeOf(`${base}/inbox`, base)).toBe("inbox");
		expect(placeOf(`${base}/plan`, base)).toBe("plan");
		expect(placeOf(`${base}/calendar`, base)).toBe("calendar");
		expect(placeOf(`${base}/files`, base)).toBe("files");
		expect(placeOf(`${base}/prototypes/blk1`, base)).toBe("prototype");
		expect(placeOf(`${base}/prototypes`, base)).toBe("prototypes");
		expect(placeOf(`${base}/uploads`, base)).toBe("files");
		expect(placeOf(`${base}/everything`, base)).toBe("files");
		// The old addresses redirect, and read as the places they redirect to.
		expect(placeOf(`${base}/b/board1/prototypes/blk1`, base)).toBe("prototype");
		expect(placeOf(`${base}/b/board1/uploads`, base)).toBe("files");
	});

	test("the bare address is Home; a doc or a canvas is a sheet", () => {
		expect(placeOf(base, base)).toBe("home");
		expect(placeOf(`${base}/docs/d1`, base)).toBe("sheet");
		expect(placeOf(`${base}/canvases/s1`, base)).toBe("sheet");
		expect(placeOf(`${base}/canvases/main`, base)).toBe("sheet");
		expect(placeOf(`${base}/c/slug`, base)).toBe("project");
	});
});

