// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { countSources, fromSource } from "./sources.ts";

const entries = [{ source: "form" }, { source: "api" }, { source: "yard" }, { source: "project" }, { source: "project" }] as const;

describe("the Feedback page's source filter", () => {
	test("counts what people sent apart from the follow-ups closed projects left", () => {
		expect(countSources([...entries])).toEqual({ all: 5, feedback: 3, "follow-ups": 2 });
		expect(countSources([])).toEqual({ all: 0, feedback: 0, "follow-ups": 0 });
	});

	test("shows everything, only feedback, or only follow-ups", () => {
		expect(entries.filter((e) => fromSource(e, "all"))).toHaveLength(5);
		expect(entries.filter((e) => fromSource(e, "feedback")).map((e) => e.source)).toEqual(["form", "api", "yard"]);
		expect(entries.filter((e) => fromSource(e, "follow-ups")).map((e) => e.source)).toEqual(["project", "project"]);
	});
});
