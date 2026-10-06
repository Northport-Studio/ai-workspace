import { describe, expect, test } from "bun:test";
import { criterionKey, tickCriterion } from "./criteria.ts";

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
