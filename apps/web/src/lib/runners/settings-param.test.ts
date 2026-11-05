// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { parseRunnerTab, runnerApproveUrl, runnerSettingsUrl, updateHrefFor, vaultFixFor } from "./settings-param.ts";

describe("runner settings addresses", () => {
	test("opening on a tab and closing keep the page and everything else in its address", () => {
		expect(runnerSettingsUrl("https://useyard.app/northport/w/atlas?tab=2#x", "rnr_1")).toBe("/northport/w/atlas?tab=2&runner=rnr_1#x");
		expect(runnerSettingsUrl("/northport?runner=rnr_1", "rnr_1", "agents")).toBe("/northport?runner=rnr_1&runner-tab=agents");
		expect(runnerSettingsUrl("/northport?runner=rnr_1&runner-tab=agents", "rnr_1", "queue")).toBe("/northport?runner=rnr_1&runner-tab=queue");
		expect(runnerSettingsUrl("/northport?tab=2&runner=rnr_1&runner-tab=network", null)).toBe("/northport?tab=2");
	});

	test("the vault approval address names the org and the runner, absolute with an origin", () => {
		expect(runnerApproveUrl("overiit", "rnr_1")).toBe("/overiit/runners?approve=rnr_1");
		expect(runnerApproveUrl("overiit", "rnr_1", "https://useyard.app/overiit/w/skullgame")).toBe("https://useyard.app/overiit/runners?approve=rnr_1");
	});

	test("a vault refusal offers admins the approval card and anyone else a link for an admin, never on official runners", () => {
		const place = (kind: string, admin: boolean) => ({ org: "overiit", runner: { id: "rnr_ws", kind }, admin, origin: "https://useyard.app" });
		expect(vaultFixFor(place("org", true))).toEqual({ admin: true, href: "/overiit/runners?approve=rnr_ws", link: "https://useyard.app/overiit/runners?approve=rnr_ws" });
		expect(vaultFixFor(place("personal", false))?.admin).toBe(false);
		// The runner the error names wins: the workspace may have moved since.
		expect(vaultFixFor(place("org", true), "rnr_old")?.href).toBe("/overiit/runners?approve=rnr_old");
		expect(vaultFixFor(place("official", true))).toBeNull();
		expect(vaultFixFor(place("official-pro", false))).toBeNull();
		expect(vaultFixFor({ org: "overiit", runner: null, admin: true, origin: "https://useyard.app" })).toBeNull();
	});

	test("a too-old runner links to its settings for someone who may update it", () => {
		const place = (kind: string, admin: boolean) => ({ org: "overiit", runner: { id: "rnr_ws", kind }, admin, origin: "https://useyard.app" });
		expect(updateHrefFor(place("org", true))).toBe("/overiit/runners?runner=rnr_ws");
		expect(updateHrefFor(place("org", false))).toBeNull();
		expect(updateHrefFor(place("personal", false))).toBe("/overiit/runners?runner=rnr_ws");
		expect(updateHrefFor(place("official", true))).toBeNull();
	});

	test("an unknown or missing tab is General", () => {
		expect(parseRunnerTab("network")).toBe("network");
		expect(parseRunnerTab("nope")).toBe("general");
		expect(parseRunnerTab(null)).toBe("general");
	});
});
