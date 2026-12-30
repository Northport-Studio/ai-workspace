// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { runAskChip, runsAskChips } from "./ask-chips.ts";

describe("runs ask chips", () => {
	test("a run is a run: ref with its number", () => {
		expect(runAskChip({ id: "run_1", number: 12, title: "CI on main" }, "ENG")).toEqual({ ref: "run:run_1", label: "CI on main", id: "ENG #12", icon: "play" });
		expect(runAskChip({ id: "run_2", number: 3, title: "Nightly" }).id).toBe("#3");
	});

	test("the overview's runs keep their order", () => {
		expect(runsAskChips([{ id: "a", number: 2, title: "A" }, { id: "b", number: 1, title: "B" }]).map((c) => c.ref)).toEqual(["run:a", "run:b"]);
	});
});
