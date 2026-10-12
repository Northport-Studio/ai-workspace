// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { turnImages } from "./turn-images.ts";

describe("turnImages", () => {
	test("paths the text names, as code, as a link or in a sentence; not URLs or fenced logs", () => {
		const text = "Saved `uploads/today.png` and [bulk](uploads/bulk.jpg), see ./shots/empty.webp.\n\n```\nwrote uploads/log.png\n```\nAlso https://example.com/x.png and `notes.md`.";
		expect(turnImages(text)).toEqual(["uploads/today.png", "uploads/bulk.jpg", "shots/empty.webp"]);
	});

	test("image files the turn wrote and the outputs of its commands, relative to their folder", () => {
		const steps = [
			{ kind: "run", detail: "yard-shot url http://localhost:5173 -o uploads/today.png --viewport 1440x900" },
			{ kind: "run", detail: 'cd ~/workspace/task && yard-shot file proto/a.html --output="shots/a phone.png"' },
			{ kind: "edit", detail: "uploads/chart.svg" },
			{ kind: "edit", detail: "uploads/chart.png" },
			{ kind: "read", detail: "uploads/old.png" },
			{ kind: "run", detail: "bun test -o out.txt" },
		];
		expect(turnImages("Done: `uploads/today.png`.", steps)).toEqual(["uploads/today.png", "~/workspace/task/shots/a phone.png", "uploads/chart.png"]);
	});
});
