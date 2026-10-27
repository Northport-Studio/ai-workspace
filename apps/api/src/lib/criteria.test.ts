import { criterionKey } from "@yard/shared";
import { describe, expect, test } from "bun:test";
import { countCriteria, finishedTitle, openCriteriaMessage, openCriteriaText, sameProgress } from "./containers.ts";
import { criteriaLines, setCriterion, tickByText, ticksToReapply } from "./criteria.ts";

/** Open criteria as they were before priorities: text, reason, blocked. */
const plain = (open: ReturnType<typeof countCriteria>["open"]) => open.map(({ text, reason, blocked }) => ({ text, reason, blocked }));
const withoutKeys = ({ openKeys: _, skippedKeys: __, skipped: ___, breakdown: ____, open, ...rest }: ReturnType<typeof countCriteria>) => ({ ...rest, open: plain(open) });

describe("countCriteria", () => {
	test("a skipped criterion is neither met nor open; a ticked one is met though it was skipped", () => {
		const spec = "- [x] One\n- [ ] Two\n  - Open: later\n- [ ] Three\n- [x] Four";
		const counted = countCriteria(spec, [criterionKey("Two"), criterionKey("Four")]);
		expect(counted.done).toBe(2);
		expect(counted.total).toBe(4);
		expect(counted.skipped).toBe(1);
		expect(plain(counted.open)).toEqual([{ text: "Three", reason: null, blocked: null }]);
		expect([...counted.skippedKeys]).toEqual([criterionKey("Two")]);
		expect(counted.openKeys.has(criterionKey("Two"))).toBe(false);
		expect(finishedTitle("Bulk", counted)).toBe("“Bulk” finished · 2/4 · 1 criterion open");
		expect(finishedTitle("Bulk", countCriteria("- [x] One\n- [ ] Two", [criterionKey("Two")]))).toBe("“Bulk” is done");
	});

	test("counts ticked and unticked items, with `*` bullets and nested items", () => {
		const spec = "# T\n\n## Acceptance criteria\n\n- [x] One\n- [X] Two\n* [ ] Three\n  - [ ] Three a\n\n- plain bullet\n";
		expect(withoutKeys(countCriteria(spec))).toEqual({ done: 2, total: 4, open: [{ text: "Three", reason: null, blocked: null }, { text: "Three a", reason: null, blocked: null }] });
	});

	test("skips the checkboxes in a fenced code block, such as an example file in the plan", () => {
		const spec = ["## Plan", "", "   ````markdown", "   - [x] 1. Parser", "   ```", "   - [ ] 2. Runner", "   ````", "", "~~~", "- [ ] tilde", "~~~", "", "## Acceptance criteria", "- [x] One", "- [ ] Two"].join("\n");
		expect(withoutKeys(countCriteria(spec))).toEqual({ done: 1, total: 2, open: [{ text: "Two", reason: null, blocked: null }] });
	});

	test("an unticked item carries the agent's `Open:` reason from the sub-bullet under it", () => {
		const spec = ["- [x] Unit tests pass", "- [ ] The e2e covers it", "  - Open: the browser tests cannot run in this container", "- [ ] Works on a phone", "  - a note that is not a reason", "  * **Open:** a person has to check it", "- [ ] Nothing said"].join("\n");
		expect(plain(countCriteria(spec).open)).toEqual([
			{ text: "The e2e covers it", reason: "the browser tests cannot run in this container", blocked: null },
			{ text: "Works on a phone", reason: "a person has to check it", blocked: null },
			{ text: "Nothing said", reason: null, blocked: null },
		]);
	});

	test("an `Open:` line that is not under an unticked item is no reason", () => {
		const spec = ["- [x] Done", "  - Open: stale note", "- [ ] Next", "- Open: not nested", "Open: a paragraph"].join("\n");
		expect(plain(countCriteria(spec).open)).toEqual([{ text: "Next", reason: null, blocked: null }]);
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

describe("countCriteria by priority, area and tag", () => {
	const spec = [
		"## Acceptance criteria",
		"### Behaviour",
		"- [x] Shift-click selects a range (must) #e2e",
		"- [ ] Delete offers undo",
		"  - Open: the toast is in",
		"- [ ] Select all covers every match (must) #e2e",
		"### Small screens",
		"- [ ] Holds at 320 px (nice) #phone",
		"- [ ] Skipped one (must)",
	].join("\n");

	test("open ones carry priority, area and tags, must-haves first", () => {
		const counted = countCriteria(spec, [criterionKey("Skipped one")]);
		expect(counted.open).toEqual([
			{ text: "Select all covers every match", reason: null, blocked: null, priority: "must", area: "Behaviour", tags: ["e2e"] },
			{ text: "Delete offers undo", reason: "the toast is in", blocked: null, priority: "should", area: "Behaviour", tags: [] },
			{ text: "Holds at 320 px", reason: null, blocked: null, priority: "nice", area: "Small screens", tags: ["phone"] },
		]);
	});

	test("the breakdown counts each priority, area and tag", () => {
		expect(countCriteria(spec, [criterionKey("Skipped one")]).breakdown).toEqual({
			marked: true,
			priorities: { must: { done: 1, total: 3, skipped: 1 }, should: { done: 0, total: 1, skipped: 0 }, nice: { done: 0, total: 1, skipped: 0 } },
			areas: [
				{ name: "Behaviour", done: 1, total: 3, skipped: 0, mustOpen: 1 },
				{ name: "Small screens", done: 0, total: 2, skipped: 1, mustOpen: 0 },
			],
			tags: [
				{ tag: "e2e", open: 1, total: 2 },
				{ tag: "phone", open: 1, total: 1 },
			],
		});
	});

	test("a spec without marks or areas: one area, every criterion a must-have", () => {
		const { breakdown } = countCriteria("## Acceptance criteria\n- [x] One\n- [ ] Two");
		expect(breakdown.marked).toBe(false);
		expect(breakdown.priorities.must).toEqual({ done: 1, total: 2, skipped: 0 });
		expect(breakdown.areas).toEqual([{ name: null, done: 1, total: 2, skipped: 0, mustOpen: 1 }]);
	});
});

describe("what is said about open criteria", () => {
	test("the notification names them, with the reason", () => {
		expect(openCriteriaText([{ text: "The e2e covers it", reason: "no browser here", blocked: null }], 1)).toBe("The agent finished, but a criterion is not ticked: “The e2e covers it” (no browser here). Continue working on it, or accept the project as it is before merging.");
		const many = Array.from({ length: 5 }, (_, i) => ({ text: `C${i}`, reason: null, blocked: null }));
		expect(openCriteriaText(many, 5)).toContain("“C0”; “C1”; “C2”, and 2 more.");
	});

	test("the notification title says done only when nothing is open", () => {
		expect(finishedTitle("Wording check", { done: 10, total: 11 })).toBe("“Wording check” finished · 10/11 · 1 criterion open");
		expect(finishedTitle("Wording check", { done: 7, total: 10 })).toBe("“Wording check” finished · 7/10 · 3 criteria open");
		expect(finishedTitle("Wording check", { done: 7, total: 10 })).not.toContain("is done");
		expect(finishedTitle("Wording check", { done: 3, total: 3 })).toBe("“Wording check” is done");
		expect(finishedTitle("Wording check", { done: 0, total: 0 })).toBe("“Wording check” is done");
	});

	test("a criterion blocked by the base branch says so, with its count", () => {
		const blocked = { repo: "atlas", branch: "main", baseSha: "a1b2c3d", failures: [], count: 14, conflict: false, checkedAt: "2026-10-06T00:00:00.000Z" };
		expect(openCriteriaText([{ text: "All tests pass", reason: "blocked by base branch", blocked }], 1)).toContain("“All tests pass” (blocked by base branch (14 failures on main))");
		expect(openCriteriaMessage([{ text: "All tests pass", reason: null, blocked }])).toContain("do not chase those failures");
	});

	test("Continue working tells the agent which ones", () => {
		const message = openCriteriaMessage([{ text: "The e2e covers it", reason: "no browser here", blocked: null }]);
		expect(message).toContain("- The e2e covers it\n  (it was left open: no browser here)");
		expect(message).toContain("Tick each one as soon as it is met and verified, with `yard criteria tick <n> --note \"<how>\"`");
		expect(message).toContain("`yard check -- <command>`");
		expect(message).toContain("`yard criteria open <n> \"<reason>\"`");
	});
});

describe("ticking and unticking in the spec", () => {
	const spec = ["## Plan", "", "```markdown", "- [ ] 1. In a fence", "```", "", "## Acceptance criteria", "", "- [x] One", "- [ ] Two", "  - Open: no browser here", "  - a note kept", "- [ ] Three", "", "Text after."].join("\n");

	test("numbers the items as countCriteria counts them, skipping fenced blocks", () => {
		expect(criteriaLines(spec).map((c) => `${c.index} ${c.checked ? "x" : " "} ${c.text}`)).toEqual(["1 x One", "2   Two", "3   Three"]);
		expect(criteriaLines(spec)).toHaveLength(countCriteria(spec).total);
	});

	test("ticking an item drops its Open: reason and keeps its other sub-bullets", () => {
		const next = setCriterion(spec, 2, { checked: true })!;
		expect(next.item.text).toBe("Two");
		expect(next.markdown).toContain("- [x] Two\n  - a note kept\n- [ ] Three");
		expect(next.markdown).not.toContain("Open: no browser here");
		// The fenced example is untouched.
		expect(next.markdown).toContain("- [ ] 1. In a fence");
		expect(withoutKeys(countCriteria(next.markdown))).toEqual({ done: 2, total: 3, open: [{ text: "Three", reason: null, blocked: null }] });
	});

	test("unticking sets the Open: reason, replacing one that is there", () => {
		const open = setCriterion(spec, 1, { checked: false, reason: "the e2e fails" })!;
		expect(open.markdown).toContain("- [ ] One\n  - Open: the e2e fails\n- [ ] Two");
		expect(plain(countCriteria(open.markdown).open)[0]).toEqual({ text: "One", reason: "the e2e fails", blocked: null });
		const again = setCriterion(spec, 2, { checked: false, reason: "a person has to check it" })!;
		expect(again.markdown).toContain("- [ ] Two\n  - Open: a person has to check it\n  - a note kept");
		expect(again.markdown).not.toContain("no browser here");
	});

	test("an item that is not there is null; nested items keep their depth", () => {
		expect(setCriterion(spec, 4, { checked: true })).toBeNull();
		expect(setCriterion(spec, 0, { checked: true })).toBeNull();
		const nested = "- [ ] Parent\n  - [ ] Child\n    - Open: later\n- [ ] Next";
		expect(setCriterion(nested, 2, { checked: true })!.markdown).toBe("- [ ] Parent\n  - [x] Child\n- [ ] Next");
		expect(setCriterion(nested, 1, { checked: false, reason: "why" })!.markdown).toBe("- [ ] Parent\n  - Open: why\n  - [ ] Child\n    - Open: later\n- [ ] Next");
	});

	test("tickByText ticks the unticked items with those texts only", () => {
		const { markdown, ticked } = tickByText(spec, ["Two", "One", "Gone"]);
		expect(ticked).toEqual(["Two"]);
		expect(countCriteria(markdown).done).toBe(2);
	});

	test("reapplying stored ticks skips the ones a person revoked, and the ones already ticked or gone", () => {
		const stored = [
			{ text: "Two", revokedAt: null },
			{ text: "Three", revokedAt: new Date() },
			{ text: "One", revokedAt: null },
			{ text: "Gone", revokedAt: null },
		];
		expect(ticksToReapply(stored, spec)).toEqual(["Two"]);
		expect(criteriaLines(spec)[1]!.reason).toBe("no browser here");
		const { markdown } = tickByText(spec, ticksToReapply(stored, spec));
		expect(criteriaLines(markdown).map((c) => c.checked)).toEqual([true, true, false]);
	});
});

describe("the stored progress file", () => {
	test("is the same whatever order its keys come back in from the database", () => {
		const parsed = { state: "done" as const, currentPhase: 2, updated: null, lastAction: "x", phases: [{ title: "A", steps: [{ n: 1, text: "Read", status: "done" as const, note: null, commit: null }] }] };
		// As jsonb gives it back: shorter keys first.
		const stored = JSON.parse('{"state":"done","phases":[{"steps":[{"n":1,"note":null,"text":"Read","commit":null,"status":"done"}],"title":"A"}],"updated":null,"lastAction":"x","currentPhase":2}');
		expect(sameProgress(parsed, stored)).toBe(true);
		expect(sameProgress(parsed, { ...stored, lastAction: "y" })).toBe(false);
		expect(sameProgress(null, undefined)).toBe(true);
	});

	test("a stored tick survives a priority or tags added to its criterion", () => {
		const marked = "- [x] One\n- [ ] Two (must) #e2e\n- [ ] Three (nice)";
		expect(ticksToReapply([{ text: "Two", revokedAt: null }], marked)).toEqual(["Two"]);
		expect(tickByText(marked, ["Two"]).markdown).toContain("- [x] Two (must) #e2e");
		expect(criteriaLines(marked).map((c) => [c.text, c.priority, c.tags])).toEqual([["One", "should", []], ["Two", "must", ["e2e"]], ["Three", "nice", []]]);
	});
});
