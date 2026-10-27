import { describe, expect, test } from "bun:test";
import { criteriaAreas, criterionKey, criterionMeta, tickCriterion } from "./criteria.ts";

describe("criterionKey", () => {
	test("the Markdown source and the rendered text match", () => {
		const source = "`apps/runner/src/version.ts` has a **minor** bump, see [the docs](https://x.dev) and [[file:a.md]](A)";
		expect(criterionKey(source)).toBe(criterionKey("apps/runner/src/version.ts has a minor bump, see the docs and A"));
	});

	test("a clipped copy matches the whole", () => {
		const long = "word ".repeat(80).trim();
		expect(criterionKey(`${long.slice(0, 199)}…`)).toBe(criterionKey(long));
	});

	test("snake_case survives", () => {
		expect(criterionKey("the test_baseline table")).toBe("the test_baseline table");
	});
});

describe("tickCriterion", () => {
	const spec = ["## Acceptance criteria", "", "- [x] Done already", "- [ ] All tests pass", "  - Open: blocked by base branch", "    (14 failures on main)", "- [ ] Docs", "  - Open: later", ""].join("\n");

	test("ticks it and drops its Open: reason", () => {
		expect(tickCriterion(spec, criterionKey("All tests pass"))).toBe(["## Acceptance criteria", "", "- [x] Done already", "- [x] All tests pass", "- [ ] Docs", "  - Open: later", ""].join("\n"));
	});

	test("null when nothing open matches", () => {
		expect(tickCriterion(spec, criterionKey("Done already"))).toBeNull();
		expect(tickCriterion(spec, criterionKey("Something else"))).toBeNull();
	});
});

describe("criterionMeta", () => {
	test("reads the priority and tags, and drops them from the text", () => {
		expect(criterionMeta("Shift-click selects a range (must) #e2e #keyboard")).toEqual({ text: "Shift-click selects a range", priority: "must", tags: ["e2e", "keyboard"] });
		expect(criterionMeta("Undo instead of a confirmation (should)")).toEqual({ text: "Undo instead of a confirmation", priority: "should", tags: [] });
		expect(criterionMeta("Holds at 320 px (Nice to have) #phone #Phone").priority).toBe("nice");
		expect(criterionMeta("Holds at 320 px (nice) #phone #Phone").tags).toEqual(["phone"]);
	});

	test("no mark: no priority", () => {
		expect(criterionMeta("The selection survives filter changes").priority).toBeNull();
	});

	test("issue numbers, link anchors and code spans are not tags", () => {
		expect(criterionMeta("Fixes #123 as in [the code](https://github.com/a/b/blob/main/x.ts#L10)").tags).toEqual([]);
		expect(criterionMeta("`#[derive(Debug)]` and `(must)` stay as they are").tags).toEqual([]);
		expect(criterionMeta("`(must)` stays as it is").priority).toBeNull();
	});

	test("a tag inside a sentence is read and kept in the text", () => {
		expect(criterionMeta("The #e2e journey covers it (must)")).toEqual({ text: "The #e2e journey covers it", priority: "must", tags: ["e2e"] });
	});
});

describe("criteriaAreas", () => {
	const spec = [
		"# Bulk",
		"- [ ] A plan checkbox (must)",
		"## Acceptance criteria",
		"- [x] Before any area",
		"### Behaviour",
		"- [ ] Shift-click selects a range (must) #e2e #keyboard",
		"- [x] Undo for 10 s",
		"```",
		"- [ ] Not a criterion (must)",
		"```",
		"### API",
		"- [ ] Partial failures (nice) #api",
		"## Out of scope",
		"- [ ] Elsewhere",
	].join("\n");

	test("areas come from ### under Acceptance criteria; unmarked ones are should once any is marked", () => {
		expect(criteriaAreas(spec)).toEqual([
			{ area: null, priority: "must", tags: [], text: "A plan checkbox", checked: false },
			{ area: null, priority: "should", tags: [], text: "Before any area", checked: true },
			{ area: "Behaviour", priority: "must", tags: ["e2e", "keyboard"], text: "Shift-click selects a range", checked: false },
			{ area: "Behaviour", priority: "should", tags: [], text: "Undo for 10 s", checked: true },
			{ area: "API", priority: "nice", tags: ["api"], text: "Partial failures", checked: false },
			{ area: null, priority: "should", tags: [], text: "Elsewhere", checked: false },
		]);
	});

	test("a spec without any mark reads every criterion as a must-have", () => {
		const items = criteriaAreas("## Acceptance criteria\n\n- [ ] One\n- [x] Two\n");
		expect(items.map((item) => [item.area, item.priority])).toEqual([[null, "must"], [null, "must"]]);
	});
});

describe("criterionKey and marks", () => {
	test("adding a priority or tags keeps the key", () => {
		expect(criterionKey("Shift-click selects a range (must) #e2e #keyboard")).toBe(criterionKey("Shift-click selects a range"));
		expect(criterionKey("Shift-click selects a range (nice)")).toBe(criterionKey("Shift-click selects a range (must)"));
	});
});
