// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { relationLabel } from "./relation.ts";

describe("relationLabel", () => {
	test("a project started from a doc says so, and the doc says it was started there", () => {
		expect(relationLabel("started_from", true)).toBe("Started from");
		expect(relationLabel("started_from", false)).toBe("Started here");
	});
	test("other relations leave it to the kind", () => {
		expect(relationLabel("mentions", true)).toBeNull();
	});
});
