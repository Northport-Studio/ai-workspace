import { describe, expect, test } from "bun:test";
import { countCriteria, finishedTitle, openCriteriaMessage, openCriteriaText } from "./containers.ts";

describe("countCriteria", () => {
	test("counts ticked and unticked items, with `*` bullets and nested items", () => {
		const spec = "# T\n\n## Acceptance criteria\n\n- [x] One\n- [X] Two\n* [ ] Three\n  - [ ] Three a\n\n- plain bullet\n";
		expect(countCriteria(spec)).toEqual({ done: 2, total: 4, open: [{ text: "Three", reason: null }, { text: "Three a", reason: null }] });
	});

	test("skips the checkboxes in a fenced code block, such as an example file in the plan", () => {
		const spec = ["## Plan", "", "   ````markdown", "   - [x] 1. Parser", "   ```", "   - [ ] 2. Runner", "   ````", "", "~~~", "- [ ] tilde", "~~~", "", "## Acceptance criteria", "- [x] One", "- [ ] Two"].join("\n");
		expect(countCriteria(spec)).toEqual({ done: 1, total: 2, open: [{ text: "Two", reason: null }] });
	});

	test("an unticked item carries the agent's `Open:` reason from the sub-bullet under it", () => {
		const spec = ["- [x] Unit tests pass", "- [ ] The e2e covers it", "  - Open: the browser tests cannot run in this container", "- [ ] Works on a phone", "  - a note that is not a reason", "  * **Open:** a person has to check it", "- [ ] Nothing said"].join("\n");
		expect(countCriteria(spec).open).toEqual([
			{ text: "The e2e covers it", reason: "the browser tests cannot run in this container" },
			{ text: "Works on a phone", reason: "a person has to check it" },
			{ text: "Nothing said", reason: null },
		]);
	});

	test("an `Open:` line that is not under an unticked item is no reason", () => {
		const spec = ["- [x] Done", "  - Open: stale note", "- [ ] Next", "- Open: not nested", "Open: a paragraph"].join("\n");
		expect(countCriteria(spec).open).toEqual([{ text: "Next", reason: null }]);
	});

	test("keeps at most 20 open items, each cut to 200 characters", () => {
		const spec = Array.from({ length: 30 }, (_, i) => `- [ ] ${String(i).padStart(2, "0")} ${"x".repeat(300)}`).join("\n");
		const { total, open } = countCriteria(spec);
		expect(total).toBe(30);
		expect(open).toHaveLength(20);
		expect(open[0]!.text.length).toBe(200);
		expect(open[0]!.text.endsWith("…")).toBe(true);
	});
});

describe("what is said about open criteria", () => {
	test("the notification names them, with the reason", () => {
		expect(openCriteriaText([{ text: "The e2e covers it", reason: "no browser here" }], 1)).toBe("The agent finished, but a criterion is not ticked: “The e2e covers it” (no browser here). Continue working on it, or accept the project as it is before merging.");
		const many = Array.from({ length: 5 }, (_, i) => ({ text: `C${i}`, reason: null }));
		expect(openCriteriaText(many, 5)).toContain("“C0”; “C1”; “C2”, and 2 more.");
	});

	test("the notification title says done only when nothing is open", () => {
		expect(finishedTitle("Wording check", { done: 10, total: 11 })).toBe("“Wording check” finished · 10/11 · 1 criterion open");
		expect(finishedTitle("Wording check", { done: 7, total: 10 })).toBe("“Wording check” finished · 7/10 · 3 criteria open");
		expect(finishedTitle("Wording check", { done: 7, total: 10 })).not.toContain("is done");
		expect(finishedTitle("Wording check", { done: 3, total: 3 })).toBe("“Wording check” is done");
		expect(finishedTitle("Wording check", { done: 0, total: 0 })).toBe("“Wording check” is done");
	});

	test("Continue working tells the agent which ones", () => {
		const message = openCriteriaMessage([{ text: "The e2e covers it", reason: "no browser here" }]);
		expect(message).toContain("- The e2e covers it\n  (it was left open: no browser here)");
		expect(message).toContain("Tick each one once it is met and verified.");
	});
});
