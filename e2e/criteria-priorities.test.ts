import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey, keepShot, openCanvas, openNextStep, toast } from "./helpers.ts";

/**
 * Acceptance criteria with areas, priorities and tags (`### Area`, `(must)`, `(should)`, `(nice)`, `#tag` in spec.md):
 * the Overview's Criteria card counts them by priority and by area and lists the open must-haves, the Plan tab groups
 * them by area and narrows them by priority and tag, and only open must-haves hold a done project up. The scripted
 * agent ticks every criterion but the ones that need a "manual check" (two must-haves and the two nice-to-haves), so
 * it finishes held up by the must-haves; once a person ticks those, it is ready for review with the nice-to-haves open.
 */
interface Ctr {
	id: string;
	slug: string;
	status: string;
	agentState: string;
	criteria: { done: number; total: number; acceptedAt?: string | null; breakdown: { priorities: Record<"must" | "should" | "nice", { done: number; total: number }> } | null };
}
let e2e: E2E;
let alex: Page;

const SPEC = `# Bulk select in the asset library

## Goal

Select many assets and act on them at once.

## Acceptance criteria

### Behaviour
- [x] Shift-click selects a range of tiles (must) #keyboard
- [ ] Select all covers every match of the filter, a manual check (must) #e2e
- [x] The selection survives filter changes (must)
- [ ] Delete offers undo for 10 s (should)

### API
- [x] POST /assets/bulk accepts up to 500 assets (must) #api
- [ ] Partial failures list which assets failed, a manual check (must) #api

### Accessibility
- [x] The bulk bar is reachable by keyboard (should) #keyboard
- [ ] The screen reader announces the count (should) #screen-reader

### Small screens
- [ ] The bulk flow passes in WebKit, a manual check (nice) #webkit
- [ ] The layout holds at 320 px wide, a manual check (nice) #phone
`;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex");
}, 120_000);
afterAll(() => e2e?.stop());

const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const plan = () => alex.locator("[data-plan-tab]");
const texts = (selector: string) => alex.locator(selector).evaluateAll((els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()));

describe("criteria with areas, priorities and tags", () => {
	test(
		"Changes names what holds it up, the Plan tab counts by priority, groups and narrows them, and open nice-to-haves do not hold the project up",
		journey("criteria-priorities", () => [alex], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Bulk select", instructions: "Bulk select in the asset library.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
			await until("the draft", () => containerOf(made.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			// The spec as a person writes it: areas, priorities and tags.
			const file = [...new Glob(`**/${made.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			writeFileSync(file, SPEC);

			// The agent works: it ticks all but the four that need a manual check. Two are must-haves: they hold it up.
			await e2e.api("alex", `/v1/containers/${made.id}/start`, { method: "POST", json: {} });
			const held = await until("done, with two must-haves open", () => containerOf(made.id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.done === 6, 120_000);
			expect(held.criteria.breakdown?.priorities.must).toMatchObject({ done: 3, total: 5 });
			await gotoProject(e2e, alex, made.slug);
			// The project opens on its Overview; the next step names what holds it up: the must-haves not ticked, by name.
			await alex.locator("[data-project-work='overview']").waitFor({ timeout: 15_000 });
			// The card waits behind the next step's chevron in the header.
			await openNextStep(alex);
			const holds = alex.locator("[data-next-panel]");
			await until("the verdict", () => holds.innerText(), (t) => t.includes("2 of 5 must-haves are not ticked.") && t.includes("Select all covers") && t.includes("Partial failures"), 30_000);
			// Held: the status names the must-haves.
			await until("the status says must-haves", () => alex.locator("[data-project-header] [data-status-pill]").first().innerText(), (t) => t === "2 must-haves open", 20_000);
			await keepShot(alex, "criteria-overview");

			// The address "Review criteria" leads to: only what holds the merge, and the tab counts it. Filters can be cleared.
			await gotoProject(e2e, alex, made.slug, "?tab=plan&criteria=must-open");
			// It says what holds the merge once, and offers the two ways on right there, not only behind the bar's "…".
			const holding = plan().locator("[data-plan-holding='2'][data-plan-must-note]");
			await holding.filter({ hasText: "2 must-haves hold up the merge." }).waitFor({ timeout: 15_000 });
			expect(await holding.getAttribute("role")).toBe("group");
			expect(await holding.getAttribute("aria-label")).toBe("Open criteria");
			expect(await holding.getByRole("button").allInnerTexts()).toEqual(["Continue working", "Accept as is"]);
			expect(await plan().getByText("hold up the merge", { exact: false }).count()).toBe(1);
			expect(await plan().locator("[data-criterion]").count()).toBe(2);
			expect(await plan().locator("[data-criterion-priority-row='must']").count()).toBe(2);
			expect(await alex.locator("[data-project-tabs]").getByRole("tab", { name: /Plan/ }).innerText()).toContain("2");
			await keepShot(alex, "criteria-holding");
			await plan().locator("[data-plan-priority]").getByRole("tab", { name: /All/ }).click();
			await plan().locator("[data-plan-filter]").getByRole("tab", { name: "Everything" }).click();
			expect(await plan().locator("[data-plan-must-note]").count()).toBe(0);
			expect(await plan().locator("[data-criterion]").count()).toBe(10);
			await alex.reload({ waitUntil: "domcontentloaded" });
			await plan().locator("[data-plan-must-note]").waitFor({ timeout: 15_000 });

			// The Plan tab: grouped by area, each group with its count, folding.
			await gotoProject(e2e, alex, made.slug, "?tab=plan");
			await plan().locator("[data-criteria-group='area:Behaviour']").waitFor({ timeout: 15_000 });
			// Counted by priority at its top.
			expect(await plan().locator("[data-criteria-tile]").evaluateAll((els) => els.map((el) => `${el.getAttribute("data-criteria-tile")} ${el.getAttribute("data-met")}`))).toEqual(["must 3/5", "should 3/3", "nice 0/2"]);
			expect(await plan().locator("[data-criteria-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-criteria-group")))).toEqual(["area:Behaviour", "area:API", "area:Accessibility", "area:Small screens"]);
			expect(await texts("[data-plan-tab] [data-criteria-group='area:Behaviour'] [data-criteria-group-head]")).toEqual(["Behaviour 3 of 4 met 1 must open"]);
			await plan().locator("[data-plan-filter]").evaluate((el) => el.scrollIntoView({ block: "start" }));
			await keepShot(alex, "criteria-plan");
			await plan().locator("[data-criteria-group='area:Behaviour'] [data-criteria-group-head] button").click();
			expect(await plan().locator("[data-criteria-group='area:Behaviour'] [data-criterion]").count()).toBe(0);
			await plan().locator("[data-criteria-group='area:Behaviour'] [data-criteria-group-head] button").click();
			expect(await plan().locator("[data-criteria-group='area:Behaviour'] [data-criterion]").count()).toBe(4);

			// Grouped by priority, then by nothing (Open / Met as always).
			await plan().locator("[data-plan-group-by]").getByRole("tab", { name: "Priority" }).click();
			expect(await plan().locator("[data-criteria-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-criteria-group")))).toEqual(["must", "should", "nice"]);
			await plan().locator("[data-plan-group-by]").getByRole("tab", { name: "None" }).click();
			expect(await plan().locator("[data-criteria-group]").evaluateAll((els) => els.map((el) => el.getAttribute("data-criteria-group")))).toEqual(["open", "met"]);
			await plan().locator("[data-plan-group-by]").getByRole("tab", { name: "Area" }).click();

			// A tag chip, then #tag in the search.
			await plan().locator("[data-plan-tag='api']").click();
			expect(await plan().locator("[data-criterion]").count()).toBe(2);
			await plan().locator("[data-plan-clear]").click();
			await plan().getByPlaceholder("Find a step, criterion or #tag…").fill("#key");
			expect(await plan().locator("[data-criterion]").count()).toBe(2);
			await plan().locator("[data-plan-clear]").click();
			expect(await plan().locator("[data-criterion]").count()).toBe(10);

			// The open must-haves: what holds the merge, with each tag's open count.
			await plan().locator("[data-plan-filter]").getByRole("tab", { name: /^Open/ }).click();
			await plan().locator("[data-plan-priority]").getByRole("tab", { name: /^Must/ }).click();
			await plan().locator("[data-plan-must-note]").waitFor({ timeout: 10_000 });
			expect(await plan().locator("[data-criterion]").count()).toBe(2);
			expect(await plan().locator("[data-plan-tag-count]").evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()))).toEqual(["#api 1/2", "#e2e 1/1", "#keyboard 0/2", "#phone 1/1", "#screen-reader 0/1", "#webkit 1/1"]);
			await plan().locator("[data-plan-filter]").evaluate((el) => el.scrollIntoView({ block: "start" }));
			await keepShot(alex, "criteria-plan-must");
			await plan().locator("[data-plan-clear]").click();

			// On a phone the strip's buttons are full width and tall enough to tap, and nothing is wider than the screen.
			await alex.setViewportSize({ width: 390, height: 844 });
			await gotoProject(e2e, alex, made.slug, "?tab=plan&criteria=must-open");
			const phoneStrip = plan().locator("[data-plan-holding]");
			await phoneStrip.getByRole("button", { name: "Accept as is" }).waitFor({ timeout: 15_000 });
			const actions = await phoneStrip.locator("[data-plan-holding-actions]").boundingBox();
			for (const name of ["Continue working", "Accept as is"]) {
				const box = (await phoneStrip.getByRole("button", { name }).boundingBox())!;
				expect(box.height).toBeGreaterThanOrEqual(44);
				expect(Math.abs(box.width - actions!.width)).toBeLessThan(2);
			}
			expect(await alex.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await phoneStrip.scrollIntoViewIfNeeded();
			await keepShot(alex, "criteria-holding-phone");
			await alex.setViewportSize({ width: 1440, height: 900 });

			// Accept as is, from the page "Review criteria" leads to: the strip goes and the bar no longer waits on the criteria.
			await gotoProject(e2e, alex, made.slug, "?tab=plan&criteria=must-open");
			await plan().locator("[data-plan-holding]").getByRole("button", { name: "Accept as is" }).click();
			await toast(alex, "Accepted as it is, merging is open").waitFor({ timeout: 15_000 });
			await until("the strip goes", () => plan().locator("[data-plan-holding]").count(), (n) => n === 0, 15_000);
			expect((await containerOf(made.id)).criteria.acceptedAt).not.toBeNull();
			await until("the bar moves on", () => alex.locator("[data-done-bar]").first().getAttribute("data-done-bar"), (kind) => !!kind && kind !== "criteria-open", 15_000);

			// A person checks the two must-haves and ticks them: only the nice-to-haves are open, and they hold nothing up.
			const ticked = (await Bun.file(file).text()).replace("- [ ] Select all covers", "- [x] Select all covers").replace("- [ ] Partial failures", "- [x] Partial failures");
			writeFileSync(file, ticked);
			const done = await until("every must-have met", () => containerOf(made.id), (c) => c.criteria.done === 8, 60_000);
			expect(done.criteria.breakdown?.priorities.must).toMatchObject({ done: 5, total: 5 });
			expect(done.criteria.breakdown?.priorities.nice).toMatchObject({ done: 0, total: 2 });
			await gotoProject(e2e, alex, made.slug);
			// Not held: the status reads where the branch stands, and the bar is ready for review.
			const label = await alex.locator("[data-project-header] [data-status-pill]").first().innerText();
			expect(label).not.toContain("open");
			// In a few words in the header; the whole sentence is its tooltip.
			await until("the done bar", () => alex.locator("[data-spec-actions] [data-next-text]").first().getAttribute("title"), (t) => /Every must-have and should is met; 2 nice-to-haves are open\./.test(t ?? ""), 20_000);
			await keepShot(alex, "criteria-review-ready");

			// On a phone, nothing is wider than the screen.
			await alex.setViewportSize({ width: 390, height: 844 });
			// The link to what holds the merge shows the criteria, not the steps.
			await gotoProject(e2e, alex, made.slug, "?tab=plan&criteria=must-open");
			await plan().locator("[data-plan-criteria]").waitFor({ timeout: 15_000 });
			expect(await plan().locator("[data-plan-steps]").count()).toBe(0);
			await gotoProject(e2e, alex, made.slug, "?tab=plan");
			await alex.locator("[data-plan-switch]").getByRole("tab", { name: /^Criteria/ }).click();
			await plan().locator("[data-criteria-group]").first().waitFor({ timeout: 15_000 });
			expect(await alex.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await plan().locator("[data-criteria-group]").first().scrollIntoViewIfNeeded();
			await keepShot(alex, "criteria-plan-phone");
			await gotoProject(e2e, alex, made.slug);
			await alex.locator("[data-project-work='overview']").waitFor({ timeout: 15_000 });
			expect(await alex.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await keepShot(alex, "criteria-overview-phone");
			await alex.setViewportSize({ width: 1440, height: 900 });

			await e2e.api("alex", `/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		}),
		300_000,
	);
});
