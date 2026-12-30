// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { OrgHomeProject } from "@yard/shared/contract";
import { NEW_OTHER_ROWS, NEW_PROJECT_ROWS, newHref, projectFoot, projectHref } from "./org-home.ts";

/* O3: what a project card's foot says, where a card opens, where New's rows go. */

const NOW = Date.parse("2026-12-30T12:00:00Z");
const project = (over: Partial<OrgHomeProject> = {}): OrgHomeProject =>
	({ id: "p1", slug: "web", key: "WEB", name: "Web", status: "ready", updatedAt: "2026-12-30T11:00:00Z", counts: { running: 0, needsYou: 0 }, ...over }) as unknown as OrgHomeProject;

describe("org home", () => {
	test("the foot says set-up first, then running work, then what needs you, else when it changed", () => {
		expect(projectFoot(project({ status: "provisioning" } as Partial<OrgHomeProject>), NOW)).toMatchObject({ text: "Setting up…", spin: true });
		expect(projectFoot(project({ status: "error" } as Partial<OrgHomeProject>), NOW).text).toBe("Set-up failed");
		expect(projectFoot(project({ counts: { running: 2, needsYou: 1 } } as Partial<OrgHomeProject>), NOW)).toMatchObject({ text: "2 running now", tone: "p-t-info" });
		expect(projectFoot(project({ counts: { running: 0, needsYou: 1 } } as Partial<OrgHomeProject>), NOW).text).toBe("1 item needs you");
		expect(projectFoot(project({ counts: { running: 0, needsYou: 3 } } as Partial<OrgHomeProject>), NOW).text).toBe("3 items need you");
		const quiet = projectFoot(project(), NOW);
		expect(quiet.tone).toBe("p-t-success");
		expect(quiet.text.startsWith("Updated ")).toBe(true);
	});

	test("a card opens the project by key, else its classic address", () => {
		expect(projectHref("acme", { key: "WEB", slug: "web" })).toBe("/acme/WEB");
		expect(projectHref("acme", { key: null, slug: "web" } as never)).toBe("/acme/w/web");
	});

	test("New: project rows open the dialog; the others go to their pages", () => {
		for (const row of NEW_PROJECT_ROWS) expect(newHref("acme", row.id)).toBeNull();
		expect(NEW_PROJECT_ROWS.some((r) => r.hint)).toBe(false);
		expect(Object.fromEntries(NEW_OTHER_ROWS.map((r) => [r.id, newHref("acme", r.id)]))).toEqual({
			automation: "/acme/all/automations?new=1",
			agent: "/acme/settings/models",
			folder: "/acme/all/files?new=folder",
			upload: "/acme/all/files?upload=1",
			repo: "/acme/settings/integrations",
			invite: "/acme/settings/members",
		});
	});
});
