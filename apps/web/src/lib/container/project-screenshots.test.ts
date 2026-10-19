// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { projectScreenshots } from "./project-screenshots.ts";

describe("projectScreenshots", () => {
	test("the pictures of .yard/screenshots/ come first, then those of uploads/, newest name first", () => {
		const paths = ["spec.md", "uploads/notes.pdf", "uploads/before.png", ".yard/screenshots/screenshot-20261018-101500.png", ".yard/report.md", ".yard/screenshots/screenshot-20261018-120000.png", "uploads/after.webp", "atlas/docs/logo.png", ".yard/attachments/x.png"];
		expect(projectScreenshots(paths)).toEqual([".yard/screenshots/screenshot-20261018-120000.png", ".yard/screenshots/screenshot-20261018-101500.png", "uploads/before.png", "uploads/after.webp"]);
	});

	test("none without pictures", () => {
		expect(projectScreenshots(["spec.md", ".yard/report.md"])).toEqual([]);
	});
});
