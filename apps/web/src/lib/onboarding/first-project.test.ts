// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { defaultStart, firstProjectChoices, firstProjectHref } from "./first-project.ts";

describe("first project step", () => {
	test("a new account with nowhere to go starts a new organization; one with a link continues there", () => {
		expect(defaultStart("/app")).toBe("setup");
		expect(defaultStart("/northport")).toBe("continue");
	});

	test("without a link a new organization is the only start; with one, the second choice says where it goes", () => {
		expect(firstProjectChoices("/app").map((c) => c.label)).toEqual(["Start a new organization"]);
		expect(firstProjectChoices("/northport")[1]?.label).toBe("Join where I was going");
		// Yard for desktop opened the sign-up: the machine is confirmed first.
		expect(defaultStart("/connect?code=K7QM-4P2X")).toBe("continue");
		expect(firstProjectChoices("/connect?code=K7QM-4P2X")[0]?.label).toBe("Connect this computer");
	});

	test("setup goes to the wizard, continue to where the person was going", () => {
		expect(firstProjectHref("setup", "/northport")).toBe("/setup");
		expect(firstProjectHref("continue", "/northport")).toBe("/northport");
	});
});
