// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { backlinkIndex } from "./backlinks.ts";

describe("backlinkIndex", () => {
	const pages = [
		{ slug: "start", title: "Start here", links: ["features/canvas", "install/cli", "features/canvas"] },
		{ slug: "features/canvas", title: "The canvas", links: ["features/canvas", "start"] },
		{ slug: "install/cli", title: "Install the CLI", links: ["features/canvas"] },
		{ slug: "lonely", title: "Nobody links here", links: [] },
	];
	const index = backlinkIndex(pages);

	test("lists each linking page once, in reading order", () => {
		expect(index.get("features/canvas")).toEqual([
			{ slug: "start", title: "Start here" },
			{ slug: "install/cli", title: "Install the CLI" },
		]);
	});

	test("a page's links to itself are not backlinks", () => {
		expect(index.get("features/canvas")?.some((link) => link.slug === "features/canvas")).toBe(false);
		expect(index.get("start")).toEqual([{ slug: "features/canvas", title: "The canvas" }]);
	});

	test("a page nobody links to has no entry", () => {
		expect(index.get("lonely")).toBeUndefined();
	});
});
