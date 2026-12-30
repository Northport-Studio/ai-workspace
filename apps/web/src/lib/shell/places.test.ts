// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { isIconName } from "@yard/shared/ui/icons.ts";
import { hrefAtScope, isScope, ORG_APPS, PLACES, phoneTabs, placeById, placeOfPath, railPlaces, SCOPE_APPS } from "./places.ts";

describe("places", () => {
	test("the rail lists the apps in the plan's order", () => {
		expect(PLACES.map((p) => p.id)).toEqual(["home", "inbox", "items", "chat", "docs", "files", "runs", "automations", "apps", "code", "photos", "prototypes", "canvas", "people", "agents"]);
		expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
		for (const p of PLACES) expect(isIconName(p.icon)).toBe(true);
	});

	test("hidden apps leave the rail", () => {
		expect(railPlaces(["photos", "code"]).map((p) => p.id)).not.toContain("photos");
		expect(railPlaces().length).toBe(PLACES.length);
	});

	test("a scope is all or a project key", () => {
		expect(isScope("all")).toBe(true);
		expect(isScope("ACME")).toBe(true);
		expect(isScope("A1")).toBe(true);
		expect(isScope("acme")).toBe(false);
		expect(isScope("A")).toBe(false);
		expect(isScope("TOOLONGKEY")).toBe(false);
	});

	test("addresses: project apps under the scope, org-wide apps under the org", () => {
		expect(placeById("items")!.href("ACME", "north")).toBe("/north/ACME/items");
		expect(placeById("home")!.href("all", "north")).toBe("/north/all");
		expect(placeById("inbox")!.href("all", "north")).toBe("/north/inbox");
		expect(placeById("inbox")!.href("ACME", "north")).toBe("/north/inbox?project=ACME");
		expect(SCOPE_APPS.has("items")).toBe(true);
		expect(SCOPE_APPS.has("home")).toBe(false);
		expect([...ORG_APPS]).toEqual(["inbox", "chat", "people", "agents"]);
		expect(placeById("agents")!.href("ACME", "north")).toBe("/north/agents");
	});

	test("which place an address is", () => {
		expect(placeOfPath("/north/ACME/items/ACME-12", "north")).toEqual({ scope: "ACME", app: "items" });
		expect(placeOfPath("/north/all", "north")).toEqual({ scope: "all", app: "home" });
		expect(placeOfPath("/north/inbox/", "north")).toEqual({ scope: null, app: "inbox" });
		expect(placeOfPath("/north/people", "north")).toEqual({ scope: null, app: "people" });
		// An agent DM (W37, the workspace chat moved into Chat) is in the Chat place.
		expect(placeOfPath("/north/chat/agent/c1", "north")).toEqual({ scope: null, app: "chat" });
		expect(placeOfPath("/north/w/main", "north")).toBeNull();
		expect(placeOfPath("/north/settings", "north")).toBeNull();
		expect(placeOfPath("/other/ACME", "north")).toBeNull();
	});

	test("switching scope keeps the app", () => {
		expect(hrefAtScope("items", "all", "north")).toBe("/north/all/items");
		expect(hrefAtScope("chat", "ACME", "north")).toBe("/north/chat?project=ACME");
		expect(hrefAtScope("nope", "ACME", "north")).toBe("/north/ACME");
	});

	test("the phone's tabs", () => {
		expect(phoneTabs().map((p) => p.id)).toEqual(["home", "inbox", "items", "chat"]);
	});
});
