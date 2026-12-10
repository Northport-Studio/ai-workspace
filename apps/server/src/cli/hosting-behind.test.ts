import { describe, expect, test } from "bun:test";
import type { HostingDoctorReport } from "@yard/shared/protocol";
import { formatDoctorReport } from "./hosting.ts";

const report = (over: Partial<HostingDoctorReport>): HostingDoctorReport => ({
	mode: "coolify",
	modeSummary: "proxy is coolify-proxy on 80/443",
	checks: [],
	skipped: [],
	proposal: null,
	route: null,
	...over,
} as HostingDoctorReport);

describe("yard hosting doctor output", () => {
	test("the mode is the first line, then the checklist with marks", () => {
		const lines = formatDoctorReport(report({
			checks: [
				{ id: "holder", status: "ok", title: "Port holder", reason: "coolify-proxy holds 443" },
				{ id: "reach", status: "fail", title: "Reachability", reason: "cannot reach 127.0.0.1:8443" },
				{ id: "fw", status: "skipped", title: "Firewall", reason: "cannot be checked without root" },
			],
		}));
		expect(lines[0]).toBe("Mode: coolify — proxy is coolify-proxy on 80/443");
		expect(lines).toContain("✓ Port holder: coolify-proxy holds 443");
		expect(lines).toContain("✗ Reachability: cannot reach 127.0.0.1:8443");
		expect(lines).toContain("- Firewall: cannot be checked without root");
	});
	test("a proposal is printed as a diff and says nothing changes without --apply", () => {
		const text = formatDoctorReport(report({
			proposal: { id: "p1", summary: "listen on the coolify gateway", changes: [], unifiedDiff: "-a\n+b\n", manual: ["paste it"], applicable: true } as never,
		})).join("\n");
		expect(text).toContain("-a\n+b");
		expect(text).toContain("paste it");
		expect(text).toContain("--apply");
	});
	test("a proposal that cannot be applied says to do it by hand", () => {
		const text = formatDoctorReport(report({
			proposal: { id: "p1", summary: "x", changes: [], unifiedDiff: "", manual: [], applicable: false } as never,
		})).join("\n");
		expect(text).toContain("by hand");
	});
});
