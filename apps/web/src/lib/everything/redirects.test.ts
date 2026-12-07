// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { everythingFromFiles, everythingFromSearch } from "./redirects.ts";

describe("old Files and Search addresses", () => {
	test("Files is Everything with the Files filter", () => {
		expect(everythingFromFiles(new URLSearchParams(""))).toBe("?kind=files");
	});

	test("a file, a folder or the editor open the same in Everything's browser", () => {
		expect(everythingFromFiles(new URLSearchParams("path=uploads/a.csv&line=4"))).toBe("?path=uploads%2Fa.csv&line=4");
		expect(everythingFromFiles(new URLSearchParams("editor"))).toBe("?editor");
		expect(everythingFromFiles(new URLSearchParams("dir=uploads"))).toBe("?dir=uploads");
		expect(everythingFromFiles(new URLSearchParams("root=repo:atlas&path=README.md"))).toBe("?root=repo%3Aatlas&path=README.md");
	});

	test("Search keeps what was searched and its kind group", () => {
		expect(everythingFromSearch(new URLSearchParams("q=hero&kinds=files"))).toBe("?q=hero&kind=files");
		expect(everythingFromSearch(new URLSearchParams("q=plan&kinds=docs"))).toBe("?q=plan&kind=doc");
		expect(everythingFromSearch(new URLSearchParams("q=plan&kinds=nope"))).toBe("?q=plan");
		expect(everythingFromSearch(new URLSearchParams(""))).toBe("");
	});
});
