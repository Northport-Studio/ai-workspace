import { describe, expect, test } from "bun:test";
import { withOpenCriteria, withRelatedPulls } from "./pulls.ts";

describe("withOpenCriteria", () => {
	test("lists the open criteria with blocked ones marked, replaces the section in place, and takes it out when none is open", () => {
		const body = "From the project.\n\n## Summary\n\nDone.";
		const first = withOpenCriteria(body, [{ text: "Docs updated", blocked: false }, { text: "`bun run check` passes", blocked: true }], 3, 8);
		expect(first).toContain("## Open criteria\n\n3 of 8 acceptance criteria are not ticked in the spec yet:");
		expect(first).toContain("- [ ] Docs updated\n- [ ] `bun run check` passes (blocked by base branch)\n- … and 1 more");
		// Edited around, and refreshed with the related pull requests beside it: one section, the new list.
		const edited = withRelatedPulls(`${first}\n\nReviewer notes.`, [{ fullName: "northport/web", number: 4, url: "https://github.com/northport/web/pull/4" }]);
		const second = withOpenCriteria(edited, [{ text: "Docs updated", blocked: false }], 1, 8);
		expect(second.match(/## Open criteria/g)).toHaveLength(1);
		expect(second).toContain("1 of 8 acceptance criteria are not ticked");
		expect(second).not.toContain("bun run check");
		expect(second).toContain("Reviewer notes.");
		expect(second).toContain("## Related pull requests");
		const done = withOpenCriteria(second, [], 0, 8);
		expect(done).not.toContain("Open criteria");
		expect(done).toContain("## Summary");
	});
});
