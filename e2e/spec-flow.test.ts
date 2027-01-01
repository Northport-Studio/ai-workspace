import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject } from "./helpers.ts";

/**
 * The spec flow on an item (W4, W12, W16): an item is started with Plan first from its page; the scripted agent drafts
 * the plan (spec.md, with its done criteria) and the Plan tab waits for a person; Request changes sends a note and
 * the agent plans again; Approve plan and run lets it work to Done, ticking the criteria; the next step bar then
 * closes the work, the item reads closed, and Reopen brings the box back.
 *
 * Pushing, pull requests and the merge are the merge queue's journey (an item started here has no repository
 * attached: items have no repository picker yet, so its next step is the no-repository one). What the old spec page
 * did (editing spec.md together, linked board blocks, references, terminals, the project's chat column, the canvas
 * chat log) went with the project page: those pages are gone, and their logic is unit tests of the API and runner.
 */
let e2e: E2E;
let alex: Page;
let project: { id: string; key: string };
const T = { timeout: 20_000 };
const pages = () => [alex];

interface ItemDto {
	id: string;
	key: string;
	status: string;
	containerId: string | null;
	statusOverride: string | null;
}
interface Ctr {
	id: string;
	status: string;
	closedAt: string | null;
}

const byRef = async (key: string) => (await e2e.api<{ item: { item: ItemDto } }>("alex", `/v1/orgs/${e2e.seeded.org.id}/items/${key}`)).item.item;
const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);

/** The item's page, on one of its tabs. */
async function openItem(key: string, tab?: string): Promise<void> {
	await gotoScope(e2e, alex, project.key, `/items/${key}${tab ? `?tab=${tab}` : ""}`);
	await alex.locator(`[data-item-page='${key}']`).waitFor(T);
}

/** Starts the item from its page with Plan first, and waits for the plan to wait for a person. */
async function planFromPage(key: string): Promise<void> {
	await openItem(key);
	const start = alex.locator("[data-item-start]");
	await start.waitFor(T);
	const button = start.locator("button").first();
	await expect(button.innerText()).resolves.toMatch(/^Plan with /);
	await button.click();
	await openItem(key, "plan");
	await alex.locator("[data-plan-approval]").waitFor({ timeout: 60_000 });
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
	alex = await e2e.open("alex", `/:org/${project.key}/items`);
}, 180_000);
afterAll(() => e2e?.stop());

describe("the spec flow on an item", () => {
	let key = "";

	test(
		"Plan with Claude on an item's page: the agent drafts the plan and its criteria, and the Plan tab waits for approval",
		journey("spec-plan", pages, async () => {
			key = (await makeItem(e2e, project.id, "Tag photos by the shelf they sit on")).key;
			await planFromPage(key);
			const criteria = alex.locator("[data-plan-criteria]");
			await criteria.waitFor(T);
			await expect(criteria.innerText()).resolves.toContain("Existing behaviour is unchanged");
			const item = await byRef(key);
			expect(item.containerId).toBeTruthy();
			await keepShot(alex, "spec-plan");
		}),
		120_000,
	);

	test(
		"Request changes sends a note and the agent plans again",
		journey("spec-changes", pages, async () => {
			await openItem(key, "plan");
			const approval = alex.locator("[data-plan-approval]");
			await approval.locator("[data-plan-request-changes]").click();
			await approval.getByRole("textbox", { name: "What to change" }).fill("Keep the shelf names as they are printed.");
			await approval.locator("[data-plan-send-changes]").click();
			// The note goes to the agent; once it has planned again the plan waits for a person again.
			await until(
				"the plan waits again",
				async () => {
					await openItem(key, "plan");
					return alex.locator("[data-plan-approval] [data-plan-approve]").count();
				},
				(n) => n > 0,
				60_000,
			);
		}),
		120_000,
	);

	test(
		"Approve plan and run: the agent works to Done, and the next step bar says what is left",
		journey("spec-approve", pages, async () => {
			await openItem(key, "plan");
			await alex.locator("[data-plan-approve]").click();
			await alex.locator("[data-plan-approval]").waitFor({ state: "detached", ...T });
			const { containerId } = await byRef(key);
			await until("the work to be done", () => containerOf(containerId!), (c) => c.status === "done", 90_000);
			// No repository is attached: the bar offers taking the files and closing the work.
			await openItem(key);
			const bar = alex.locator("[data-item-next-step]");
			await bar.waitFor({ timeout: 30_000 });
			expect(await bar.getAttribute("data-item-next-step")).toBe("no-repo");
			await bar.locator("[data-next-action='close']").waitFor(T);
			await keepShot(alex, "spec-done");
		}),
		150_000,
	);

	test(
		"Close project from the bar: the confirm says what happens, the item reads closed, and Reopen brings the box back",
		journey("spec-close", pages, async () => {
			await openItem(key);
			await alex.locator("[data-item-next-step] [data-next-action='close'] button").first().click();
			const confirm = alex.getByRole("dialog", { name: "Close this work?" });
			await confirm.waitFor(T);
			await expect(confirm.innerText()).resolves.toContain("can be reopened later");
			await confirm.getByRole("button", { name: "Close", exact: true }).click();
			await alex.locator("[data-item-closed]").waitFor(T);
			const { containerId } = await byRef(key);
			await until("the box to be closed", () => containerOf(containerId!), (c) => !!c.closedAt);

			await alex.locator("[data-item-reopen-box]").click();
			await alex.locator("[data-item-closed]").waitFor({ state: "detached", ...T });
			await until("the box to be open again", () => containerOf(containerId!), (c) => !c.closedAt);
		}),
		90_000,
	);

	test("the spec flow logged no errors", () => {
		expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
	});
});
