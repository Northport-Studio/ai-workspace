// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { turnImages } from "./turn-images.ts";

test("generated output images survive when no Markdown image embed is present", () => {
	expect(turnImages("The result is `.yard/screenshots/after.png`.\n\n```sh\nignore uploads/never.png\n```", [
		{ kind: "edit", detail: "uploads/plot.svg" },
		{ kind: "edit", detail: "uploads/plot.png" },
		{ kind: "run", detail: "yard-shot url http://localhost:4173 -o .yard/screenshots/after.png" },
	])).toEqual(["uploads/plot.png", ".yard/screenshots/after.png"]);
});
