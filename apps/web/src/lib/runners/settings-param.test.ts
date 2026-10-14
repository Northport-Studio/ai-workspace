// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { parseRunnerTab, runnerSettingsUrl } from "./settings-param.ts";

describe("runner settings addresses", () => {
	test("opening on a tab and closing keep the page and everything else in its address", () => {
		expect(runnerSettingsUrl("https://useyard.app/northport/w/atlas?tab=2#x", "rnr_1")).toBe("/northport/w/atlas?tab=2&runner=rnr_1#x");
		expect(runnerSettingsUrl("/northport?runner=rnr_1", "rnr_1", "agents")).toBe("/northport?runner=rnr_1&runner-tab=agents");
		expect(runnerSettingsUrl("/northport?runner=rnr_1&runner-tab=agents", "rnr_1", "queue")).toBe("/northport?runner=rnr_1&runner-tab=queue");
		expect(runnerSettingsUrl("/northport?tab=2&runner=rnr_1&runner-tab=network", null)).toBe("/northport?tab=2");
	});

	test("an unknown or missing tab is General", () => {
		expect(parseRunnerTab("network")).toBe("network");
		expect(parseRunnerTab("nope")).toBe("general");
		expect(parseRunnerTab(null)).toBe("general");
	});
});
