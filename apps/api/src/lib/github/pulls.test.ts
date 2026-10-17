import { describe, expect, test } from "bun:test";
import { withOpenCriteria, withRelatedPulls } from "./pulls.ts";

describe("the Open criteria section of a pull request", () => {
	const body = "From the project Bulk select.\n\n## Summary\n\nAdded bulk select.";
	const open = [{ text: "The e2e covers it", reason: "no browser here" }, { text: "Works on a phone" }];

	test("goes first, as a checklist with each reason", () => {
		const next = withOpenCriteria(body, open);
		expect(next).toStartWith("<!-- yard:criteria -->\n## Open criteria\n\n");
		expect(next).toContain("- [ ] The e2e covers it\n  - Open: no browser here\n- [ ] Works on a phone\n<!-- /yard:criteria -->\n\nFrom the project Bulk select.");
		expect(next).toEndWith("Added bulk select.");
	});

	test("lists the skipped criteria under their own heading, with the reason, also when none is open", () => {
		const next = withOpenCriteria(body, [], [{ text: "Long-press selects", reason: "touch comes later" }]);
		expect(next).toStartWith("<!-- yard:criteria -->\n## Skipped criteria\n\n");
		expect(next).toContain("- Long-press selects\n  - Skipped: touch comes later\n<!-- /yard:criteria -->");
		expect(next).not.toContain("Open criteria");
		expect(withOpenCriteria(next, [], [])).toBe(body);
	});

	test("is replaced in place, and goes when nothing is open", () => {
		const first = withOpenCriteria(body, open);
		const fewer = withOpenCriteria(first, [open[1]!]);
		expect(fewer).not.toContain("The e2e covers it");
		expect(fewer.match(/yard:criteria -->/g)).toHaveLength(2);
		expect(withOpenCriteria(fewer, [])).toBe(body);
		expect(withOpenCriteria(body, [])).toBe(body);
	});

	test("what people wrote around it is kept, and the related pull requests section too", () => {
		const edited = `${withOpenCriteria(body, open)}\n\nReviewer note: check the grid.`;
		const related = withRelatedPulls(edited, [{ fullName: "northport/design-system", number: 4, url: "https://github.com/northport/design-system/pull/4" }]);
		const next = withOpenCriteria(related, [open[0]!]);
		expect(next).toStartWith("<!-- yard:criteria -->");
		expect(next).toContain("Reviewer note: check the grid.");
		expect(next).toContain("[northport/design-system#4]");
		expect(next).not.toContain("Works on a phone");
		const cleared = withOpenCriteria(next, []);
		expect(cleared).toStartWith("From the project Bulk select.");
		expect(cleared).toContain("Reviewer note: check the grid.");
		expect(cleared).toContain("<!-- yard:related -->");
		// Someone moved the section down: it is still found and replaced, and goes back to the top.
		const moved = `${body}\n\n${withOpenCriteria("", open)}`;
		expect(withOpenCriteria(moved, [open[1]!])).toStartWith("<!-- yard:criteria -->");
		expect(withOpenCriteria(moved, [])).toBe(body);
	});
});
