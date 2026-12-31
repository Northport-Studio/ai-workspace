// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { isIconName } from "@yard/shared/ui/icons.ts";
import { homePlaces, hrefAtScope, isScope, offRailPlaces, ORG_APPS, PLACES, pageOfPath, phoneMore, phoneTabs, placeById, placeOfPath, railPlaces, SCOPE_APPS } from "./places.ts";

describe("places", () => {
	test("the rail lists the apps in the plan's order", () => {
		expect(PLACES.map((p) => p.id)).toEqual(["home", "inbox", "chat", "items", "docs", "files", "photos", "prototypes", "runs", "automations", "apps", "code", "canvas", "calendar", "insights", "feedback", "research", "people", "agents"]);
		expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
		for (const p of PLACES) expect(isIconName(p.icon)).toBe(true);
	});

	test("hidden apps leave the rail", () => {
		expect(railPlaces(["photos", "code"]).map((p) => p.id)).not.toContain("photos");
	});

	test("the rail is the spec's: Home, Inbox, Chat | Items … Apps; Code, Canvas, People and Agents stay off it", () => {
		expect(railPlaces([], new Set(["calendar", "insights", "feedback"] as const)).map((p) => p.id)).toEqual(["home", "inbox", "chat", "items", "docs", "files", "photos", "prototypes", "runs", "automations", "apps"]);
		expect(PLACES.find((p) => p.sep)?.id).toBe("items");
		expect(offRailPlaces().map((p) => p.id)).toEqual(["code", "canvas", "research", "people", "agents"]);
		expect(offRailPlaces(new Set(["research"] as const)).map((p) => p.id)).not.toContain("research");
		expect(phoneMore().map((p) => p.id)).toContain("research");
		expect(homePlaces().map((p) => p.id)).toContain("code");
		expect(phoneMore().map((p) => p.id)).toContain("prototypes");
	});

	test("a feature switched off (Settings › Features) leaves the rail and the phone's More; its address stays", () => {
		const off = new Set(["calendar", "insights"] as const);
		expect(railPlaces([], off).map((p) => p.id)).not.toContain("calendar");
		expect(railPlaces([], off).map((p) => p.id)).toContain("feedback");
		expect(phoneMore(off).map((p) => p.id)).not.toContain("calendar");
		expect(placeById("calendar")!.href("ACME", "north")).toBe("/north/ACME/calendar");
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

	test("the pages with no rail button have names too: Settings, Mods, Pinned, History", () => {
		expect(pageOfPath("/acme/settings/features", "acme")).toMatchObject({ scope: null, id: "settings", label: "Settings", rest: ["features"] });
		expect(pageOfPath("/acme/SHED/settings/general", "acme")).toMatchObject({ scope: "SHED", id: "settings", rest: ["general"] });
		expect(pageOfPath("/acme/mods/add", "acme")?.label).toBe("Mods");
		expect(pageOfPath("/acme/pinned", "acme")?.label).toBe("Pinned");
		expect(pageOfPath("/acme/all/history", "acme")?.label).toBe("History");
		expect(pageOfPath("/acme/SHED/items", "acme")).toMatchObject({ id: "items", label: "Items", rest: [] });
		expect(pageOfPath("/acme/nowhere", "acme")).toBeNull();
	});
});
