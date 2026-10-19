import { describe, expect, test } from "bun:test";
import { readReport, REPORT_MAX, reportFollowUps, reportParts } from "./report.ts";

describe("the report file", () => {
	test("a missing or empty file is no report", () => {
		expect(readReport(null)).toBeNull();
		expect(readReport(" \n\n")).toBeNull();
		expect(readReport("# Bulk select\r\n\r\nDone.\r\n")).toBe("# Bulk select\n\nDone.");
	});

	test("a long one is cut at the end of a line, and says so", () => {
		const long = `# Report\n\n${"A line of the report.\n".repeat(4000)}`;
		const kept = readReport(long)!;
		expect(kept.length).toBeLessThanOrEqual(REPORT_MAX);
		expect(kept).toContain("A line of the report.\n\n_The report is longer");
		expect(kept.endsWith("`.yard/report.md`._\n")).toBe(true);
	});

	test("its first heading is its title", () => {
		expect(reportParts("# Bulk select in the asset library\n\n## What changed\n\nA bar.")).toEqual({ title: "Bulk select in the asset library", body: "## What changed\n\nA bar." });
		expect(reportParts("## What changed\n\nA bar.")).toEqual({ title: null, body: "## What changed\n\nA bar." });
	});
});

describe("the follow-ups of a report", () => {
	test("its own section is listed item by item and taken out of the text", () => {
		const body = "## Summary\nDone.\n\n## Follow-ups\n- **Retire a vault without holders**: an org whose holders are all gone stays waiting.\n  Needs a decision.\n- Re-enter secrets after a reset. It is a second step.\n\n## For the reviewer\n- A risk.";
		expect(reportFollowUps(body)).toEqual({
			body: "## Summary\nDone.\n\n## For the reviewer\n- A risk.",
			items: [
				{ title: "Retire a vault without holders", detail: "An org whose holders are all gone stays waiting. Needs a decision." },
				{ title: "Re-enter secrets after a reset", detail: "Re-enter secrets after a reset. It is a second step." },
			],
		});
	});

	test("an empty section stays as it was written", () => {
		const body = "## Follow-ups\nNone.";
		expect(reportFollowUps(body)).toEqual({ body, items: [] });
	});

	test("an older report keeps its text, and its reviewer items that call themselves a follow-up count", () => {
		const body = "## For the reviewer\n- The vault stays waiting for ever. This is a follow-up decision, not part of this fix.\n- No follow-up needed for the docs.\n- A migration.";
		expect(reportFollowUps(body)).toEqual({ body, items: [{ title: "The vault stays waiting for ever", detail: "The vault stays waiting for ever. This is a follow-up decision, not part of this fix." }] });
		expect(reportFollowUps("## Summary\nA follow-up is planned.")).toEqual({ body: "## Summary\nA follow-up is planned.", items: [] });
	});
});
