import { describe, expect, test } from "bun:test";
import { readReport, REPORT_MAX, reportParts } from "./report.ts";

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
