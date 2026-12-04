// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, mock, test } from "bun:test";

// `goto` only exists in the browser; the addresses are what is tested here.
mock.module("$app/navigation", () => ({ goto: async () => {} }));
const { orgSettingsFromPath, orgSettingsUrl, parseOrgSection } = await import("./tabs.ts");

describe("organization settings addresses", () => {
	test("an old settings page opens its section over the organization's home, with what the address carried", () => {
		expect(orgSettingsFromPath("northport", "members", "?from=email")).toBe("/northport?from=email&org-settings=members");
		expect(orgSettingsFromPath("northport", "billing", "")).toBe("/northport?org-settings=general");
		expect(orgSettingsFromPath("northport", "repositories", "?github=connected")).toBe("/northport?github=connected&org-settings=repositories");
		expect(orgSettingsFromPath("northport", undefined, "")).toBe("/northport?org-settings=general");
		expect(orgSettingsFromPath("northport", "nonsense", "")).toBe("/northport?org-settings=general");
	});

	test("opening and closing keep the page and everything else in its address", () => {
		expect(orgSettingsUrl("https://useyard.app/northport/w/atlas?settings=general#x", "storage")).toBe("/northport/w/atlas?settings=general&org-settings=storage#x");
		expect(orgSettingsUrl("/northport/w/atlas?tab=2&org-settings=storage", null)).toBe("/northport/w/atlas?tab=2");
		expect(parseOrgSection(null)).toBeNull();
		expect(parseOrgSection("api-keys")).toBe("api-keys");
		expect(parseOrgSection("nope")).toBe("general");
	});
});
