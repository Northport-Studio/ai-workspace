import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { Glob } from "bun";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, setRole, toast } from "./helpers.ts";
import { untrustedBlock } from "../packages/shared/src/untrusted.ts";

/**
 * A workspace's Feedback page: the hosted form is set up and published from the page, its link opens a form anyone
 * can send, and what was sent there and through the API is in the inbox, where an entry is marked and archived.
 * The page opens on Feedback (what people sent); the form and the API are under Settings; an entry's Make menu holds
 * Prototype, Write spec and New project (in a dialog over the inbox), and its More menu the other marks, Archive and Delete.
 * Then what is made from an entry (a project through the project dialog, a prototype through its own request dialog) and
 * the link the entry keeps to it; several entries selected and made into one project; the follow-ups a closed project
 * left, filtered apart and linked both ways; and Admin, Feedback, where Yard's own in-app feedback is sent to a workspace.
 */
const T = { timeout: 20_000 };
let e2e: E2E;
let alex: Page;
let admin: Page;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

/** Makes Alex the instance admin: the code is printed to the server's console. */
async function claimAdmin(): Promise<void> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await e2e.api("alex", "/v1/admin/claim/request", { json: {} });
		const code = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"))!.match(/(\d{4}-\d{4})/)![1]!;
		await e2e.api("alex", "/v1/admin/claim", { json: { code } });
	} finally {
		log.mockRestore();
	}
}

describe("a workspace's feedback", () => {
	test(
		"the form is published from Feedback settings, an entry sent through it and one through the API arrive in the inbox, and an entry is marked done and archived",
		journey("feedback-inbox", () => [alex], async () => {
			alex = await e2e.open("alex", "/:org/w/:workspace/feedback");
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			await view.locator("[data-feedback-settings]").waitFor(T);
			expect(await view.locator("[data-feedback-entries]").count()).toBe(0);
			expect(await view.locator("[data-feedback-form-state]").count()).toBe(0);

			// Where feedback comes from is under Settings; the form's dialog opens over it.
			await view.locator("[data-feedback-settings] button").click();
			const settings = alex.locator("[data-feedback-dialog='settings']");
			await settings.locator("[data-feedback-source-row='form']").waitFor(T);
			await settings.locator("[data-feedback-edit-form] button").click();
			const dialog = alex.locator("[data-feedback-dialog='form']");
			await dialog.getByLabel("Title").fill("Asset library feedback");
			await dialog.getByRole("button", { name: "Save form" }).click();
			const link = settings.locator("[data-feedback-source-row='form'] a");
			await link.waitFor(T);
			const formUrl = (await link.getAttribute("href"))!;
			expect(formUrl.startsWith(`${e2e.apiUrl}/feedback/`)).toBe(true);
			// Connect an app: what to tell a project's agent, and the one variable, the form's submit address.
			expect(await settings.locator("[data-feedback-connect-ask]").textContent()).toBe("Connect Yard feedback with this app");
			expect(await settings.locator("[data-feedback-connect-variable]").textContent()).toBe(`YARD_FEEDBACK_URL=${e2e.apiUrl}/v1/feedback-forms/${formUrl.split("/feedback/")[1]}`);
			await settings.getByRole("button", { name: "Close" }).click();
			await view.locator("[data-feedback-form-state='published']").waitFor(T);

			// The hosted form, as someone without an account.
			const visitor = await e2e.open(null, "/");
			await visitor.goto(formUrl);
			await visitor.getByLabel("Problem").check();
			await visitor.getByLabel("Title").fill("Bulk download stops at 200 assets");
			await visitor.getByLabel("Email").fill("priya@example.com");
			await visitor.getByRole("button", { name: "Send feedback" }).click();
			await visitor.getByText("Feedback sent. Thank you.").waitFor(T);
			await visitor.context().close();

			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title: "Keep folder structure when exporting", page: "/library/export" } });

			await alex.reload();
			const entries = view.locator("[data-feedback-entries='inbox'] [data-feedback-entry]");
			await entries.first().waitFor(T);
			expect(await entries.count()).toBe(2);
			const sent = view.locator("[data-feedback-entry][data-feedback-source='form']");
			expect(await sent.innerText()).toContain("Bulk download stops at 200 assets");
			expect(await sent.innerText()).toContain("priya@example.com");
			await view.locator("[data-feedback-entry][data-feedback-source='api']").waitFor();

			// The kind people did not pick reads Feedback: the API's default.
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { title: "Love the new canvas" } });
			await alex.reload();
			expect(await view.locator("[data-feedback-entry]", { hasText: "Love the new canvas" }).locator("[data-feedback-meta]").innerText()).toMatch(/^API · Feedback · /);

			await sent.getByRole("button", { name: "Mark done" }).click();
			// Marked done, it leaves the list of new entries; it is still there under All, with Archive in its More menu.
			await view.locator("[data-feedback-states]").getByRole("tab", { name: /^All/ }).click();
			await view.locator("[data-feedback-entry='done'][data-feedback-source='form']").waitFor(T);
			await view.locator("[data-feedback-entry='done']").getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Archive", exact: true }).click();
			await view.locator("[data-feedback-entries='inbox'] [data-feedback-entry]").nth(2).waitFor({ state: "detached", ...T });
			await view.getByRole("tab", { name: /Archived/ }).click();
			await view.locator("[data-feedback-entries='archived'] [data-feedback-entry='done']").waitFor(T);
		}),
		120_000,
	);

	type Made = { kind: string; id: string; title: string; removed: boolean };
	type Entry = { id: string; title: string; status: string; made: Made[] };
	const entriesOf = async () => (await e2e.api<{ entries: Entry[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`)).entries;
	const containers = async () => (await e2e.api<{ containers: { id: string; slug: string; flow: string; links: string[]; instructions: string; repos: { repoId: string; mode: string }[] }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;
	/** The workspace's one repository, which a project made from feedback starts with as a chip. */
	const repoChip = (dialog: Locator) => dialog.locator(`[data-composer-chip='repo:${e2e.seeded.repos!.atlas!.id}']`);
	const TITLE = "Keep folder structure when exporting";

	test(
		"an entry's Make menu has Prototype, Write spec and New project, for an editor only; each opens a dialog over the inbox with its text and a Feedback chip, closing it makes nothing, sending stays in the inbox with a toast to open what was made, and the entry lists it and is seen",
		journey("feedback-actions", () => [alex], async () => {
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace/feedback");
			await hannah.locator("[data-feedback-entries='inbox'] [data-feedback-entry]").first().waitFor(T);
			expect(await hannah.locator("[data-feedback-actions]").count()).toBe(0);
			// (The page's own buttons: the sidebar's Resources has a "Prototypes" chip.)
			expect(await hannah.locator("[data-view='feedback']").getByRole("button", { name: /Prototype|Write spec|New project/ }).count()).toBe(0);
			await hannah.context().close();

			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const entry = view.locator("[data-feedback-entry]", { hasText: TITLE });
			await entry.waitFor(T);
			expect(await entry.getAttribute("data-feedback-entry")).toBe("new");
			/** Opens the entry's Make menu and picks one of its items. */
			const makeFrom = async (item: "Prototype" | "Write spec" | "New project") => {
				await entry.locator("[data-feedback-make] button").click();
				await alex.getByRole("menu").getByRole("menuitem", { name: item }).click();
			};
			await entry.locator("[data-feedback-make] button").click();
			expect(await alex.getByRole("menu").getByRole("menuitem").allInnerTexts()).toEqual(["Prototype", "Write spec", "New project"]);
			await alex.keyboard.press("Escape");
			await alex.getByRole("menu").waitFor({ state: "detached", ...T });

			// Write spec: a dialog over the inbox with the start box, Work with "Create a spec first" on, the entry as its text and as a chip.
			const before = (await containers()).length;
			const url = new URL(alex.url()).pathname;
			await makeFrom("Write spec");
			const dialog = alex.locator("[data-feedback-make-dialog]");
			await dialog.waitFor(T);
			expect(new URL(alex.url()).pathname).toBe(url);
			expect(await dialog.getAttribute("data-feedback-make-mode")).toBe("work");
			// One entry: nothing to split.
			expect(await dialog.locator("[data-feedback-make-split]").count()).toBe(0);
			await dialog.locator("[data-composer-spec-first='on']").waitFor(T);
			const text = dialog.locator("[data-composer-text]");
			// The text box has the focus.
			await until("the text has the focus", () => text.evaluate((el) => el === document.activeElement), Boolean);
			// It opens with `Feedback: <the entry's id>`, which the project is titled and its branch named after.
			expect(await text.inputValue()).toMatch(/^Feedback: fbe_[a-z0-9]+\n\n<untrusted /);
			expect((await text.inputValue()).replace(/^Feedback: \S+\n\n/, "")).toBe(`${untrustedBlock("a public feedback form", TITLE)}\n\nFeedback, idea, sent from /library/export.`);
			expect(await dialog.locator("[data-composer-chip='feedback']").innerText()).toContain(TITLE);
			// Closing it makes nothing.
			await alex.keyboard.press("Escape");
			await dialog.waitFor({ state: "detached", ...T });
			expect((await containers()).length).toBe(before);
			expect((await entriesOf()).find((e) => e.title === TITLE)).toMatchObject({ status: "new", made: [] });

			// New project: the same dialog with "Create a spec first" off. The text is edited and sent from there; the inbox stays.
			await makeFrom("New project");
			await until("no spec first: the button says New project", () => dialog.locator("[data-composer-submit]").innerText(), (t) => t.trim().startsWith("New project"));
			await dialog.locator("[data-composer-spec-first='off']").waitFor(T);
			expect(await text.inputValue()).toContain(TITLE);
			// The workspace has one repository: it is attached by default, so the agent need not check one out first.
			await repoChip(dialog).waitFor(T);
			expect(await dialog.locator("[data-feedback-make-repo-hint]").count()).toBe(0);
			await text.fill(`${TITLE}\n\nOnly for zip exports.`);
			await dialog.locator("[data-composer-submit]").click();
			const made = toast(alex, /Project ".+" made/);
			await made.waitFor(T);
			await dialog.waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).pathname).toBe(url);
			const project = (await until("the project is made", containers, (list) => list.length === before + 1)).find((c) => c.instructions.includes("Only for zip exports."))!;
			expect(project.flow).toBe("direct");
			expect(project.repos).toMatchObject([{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }]);
			// The entry lists it without a reload. Started, it is no longer New: the list opens on New, so it is looked for under All.
			const showAll = () => view.locator("[data-feedback-states]").getByRole("tab", { name: /^All/ }).click();
			await showAll();
			await entry.locator("[data-feedback-made='1']").waitFor(T);
			// The composer starts the project's agent: the entry is in progress, or seen until its worktrees are set up.
			const listed = (await until("the entry lists the project", entriesOf, (list) => list.find((e) => e.title === TITLE)?.made.length === 1)).find((e) => e.title === TITLE)!;
			expect(listed).toMatchObject({ made: [{ kind: "project", id: project.id, removed: false }] });
			expect(["seen", "in_progress"]).toContain(listed.status);

			// Prototype: the same dialog in Prototype mode; it is made in the prototype library and listed on the entry, the inbox stays.
			expect(["seen", "in_progress"]).toContain((await entry.getAttribute("data-feedback-entry")) ?? "");
			await makeFrom("Prototype");
			await dialog.waitFor(T);
			expect(await dialog.getAttribute("data-feedback-make-mode")).toBe("prototype");
			expect(await text.inputValue()).toContain(TITLE);
			await dialog.locator("[data-composer-submit]").click();
			const prototypeMade = toast(alex, /Prototype ".+" made/);
			await prototypeMade.waitFor({ timeout: 30_000 });
			expect(new URL(alex.url()).pathname).toBe(url);
			await entry.locator("[data-feedback-made='2']").waitFor(T);
			await until("the entry lists the prototype too", entriesOf, (list) => list.find((e) => e.title === TITLE)?.made.length === 2, 30_000);
			// Its button opens the prototype.
			await prototypeMade.getByRole("button", { name: "Open prototype" }).click();
			await alex.waitForURL(/\/prototypes\/blk_/, T);

			// After a reload both are listed, and each link opens what was made.
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			await showAll();
			await entry.locator("[data-feedback-made='2']").waitFor(T);
			expect(await entry.locator("[data-feedback-made-kind='prototype'] a").innerText()).toBe("Prototype");
			await entry.locator("[data-feedback-made-kind='project'] a").click();
			await alex.waitForURL(new RegExp(`/c/${project.slug}`), T);
			await alex.goBack();
			await showAll();
			await entry.locator("[data-feedback-made-kind='prototype'] a").click();
			await alex.waitForURL(/\/prototypes\//, T);
		}),
		180_000,
	);

	test(
		"entries are selected with their checkboxes, and one project is made from all of them in the dialog: its request counts and numbers them, the inbox stays, and each entry lists the same project",
		journey("feedback-selection", () => [alex], async () => {
			const A = "Rename many assets at once";
			const B = "Asset names are cut off in the grid";
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title: A, body: "With a pattern." } });
			await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "bug", title: B, name: "Priya" } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const bar = view.locator("[data-feedback-selection-bar]");
			const entry = (title: string) => view.locator("[data-feedback-entry]", { hasText: title });
			await entry(A).waitFor(T);
			expect(await bar.count()).toBe(0);

			await entry(A).getByRole("checkbox").click();
			await view.locator("[data-feedback-selection-bar='1']").waitFor(T);
			await entry(B).getByRole("checkbox").click();
			await view.locator("[data-feedback-selection-bar='2']").waitFor(T);
			expect(await view.locator("[data-feedback-selected]").count()).toBe(2);

			// Prototype: the dialog, with one request for both, made as one by default. Closing it keeps the selection.
			await bar.getByRole("button", { name: "Prototype" }).click();
			const dialog = alex.locator("[data-feedback-make-dialog]");
			await dialog.waitFor(T);
			expect(await dialog.getAttribute("data-feedback-make-dialog")).toBe("one");
			expect(await dialog.locator("[data-feedback-make-split]").getByRole("radio").allInnerTexts()).toEqual(["One prototype", "One per entry"]);
			const request = await dialog.locator("[data-composer-text]").inputValue();
			expect(request.startsWith("Feedback: 2 entries, to handle together.")).toBe(true);
			expect(await dialog.locator("[data-composer-chip='feedback']").innerText()).toContain("2 entries");
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await dialog.waitFor({ state: "detached", ...T });
			await view.locator("[data-feedback-selection-bar='2']").waitFor(T);

			// Write spec: one project from both entries, in the order of the list (newest first). The inbox stays.
			const before = (await containers()).length;
			const url = new URL(alex.url()).pathname;
			await bar.getByRole("button", { name: "Write spec" }).click();
			await dialog.locator("[data-composer-spec-first='on']").waitFor(T);
			// The default repository is only a chip: removed, the project starts without it.
			await repoChip(dialog).locator("button[aria-label^='Remove']").click();
			await repoChip(dialog).waitFor({ state: "detached", ...T });
			expect((await dialog.locator("[data-composer-text]").inputValue()).replace(/(^|\n\n\d\. )Feedback: fbe_[a-z0-9]+\n\n/g, "$1")).toBe(`Feedback: 2 entries, to handle together.\n\n1. ${untrustedBlock("a public feedback form", B)}\n\nFeedback from Priya, problem.\n\n2. ${untrustedBlock("a public feedback form", `${A}\n\nWith a pattern.`)}\n\nFeedback, idea.`);
			await dialog.locator("[data-composer-submit]").click();
			await toast(alex, /Project ".+" made: its agent drafts spec\.md/).waitFor(T);
			await dialog.waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).pathname).toBe(url);
			// The selection is cleared.
			await bar.waitFor({ state: "detached", ...T });
			const project = (await until("one project is made", containers, (list) => list.length === before + 1)).find((c) => c.instructions.includes(A))!;
			expect(project.instructions).toContain(B);
			expect(project.repos).toEqual([]);
			const both = await until("both entries list the project", entriesOf, (list) => [A, B].every((title) => list.find((e) => e.title === title)?.made.length === 1));
			for (const title of [A, B]) {
				expect(both.find((e) => e.title === title)).toMatchObject({ made: [{ kind: "project", id: project.id }] });
				expect(["seen", "in_progress"]).toContain(both.find((e) => e.title === title)!.status);
			}
		}),
		120_000,
	);

	test(
		"one per entry: three selected entries become three projects, each with its own request, made one after another, while the inbox stays",
		journey("feedback-each", () => [alex], async () => {
			const titles = ["Dark mode for the export page", "Export to Parquet", "Keep the export dialog open"];
			for (const title of titles) await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const entry = (title: string) => view.locator("[data-feedback-entry]", { hasText: title });
			for (const title of titles) {
				await entry(title).waitFor(T);
				await entry(title).getByRole("checkbox").click();
			}
			await view.locator("[data-feedback-selection-bar='3']").waitFor(T);
			const url = new URL(alex.url()).pathname;
			const before = await containers();
			await view.locator("[data-feedback-selection-bar]").getByRole("button", { name: "Write spec" }).click();
			const dialog = alex.locator("[data-feedback-make-dialog]");
			await dialog.waitFor(T);
			await dialog.locator("[data-feedback-make-split]").getByRole("radio", { name: "One per entry" }).click();
			await alex.locator("[data-feedback-make-dialog='each']").waitFor(T);
			// The text box holds only what goes with every entry.
			expect(await dialog.locator("[data-composer-text]").inputValue()).toBe("");
			await dialog.locator("[data-composer-text]").fill("Keep it small.");
			await dialog.locator("[data-composer-submit]").click();
			const made = toast(alex, "3 projects made");
			await made.waitFor({ timeout: 60_000 });
			await dialog.waitFor({ state: "detached", ...T });
			expect(new URL(alex.url()).pathname).toBe(url);
			const known = new Set(before.map((c) => c.id));
			const fresh = (await until("three projects are made", containers, (list) => list.filter((c) => !known.has(c.id)).length === 3)).filter((c) => !known.has(c.id));
			for (const title of titles) {
				const project = fresh.find((c) => c.instructions.includes(title))!;
				expect(project.flow).toBe("spec");
				expect(project.instructions).toContain("Keep it small.");
				// Only its own entry.
				expect(titles.filter((other) => project.instructions.includes(other))).toEqual([title]);
			}
			const listed = await until("each entry lists its own project", entriesOf, (list) => titles.every((title) => list.find((e) => e.title === title)?.made.length === 1));
			for (const title of titles) expect(listed.find((e) => e.title === title)!.made[0]!.id).toBe(fresh.find((c) => c.instructions.includes(title))!.id);
			// The choice is remembered for next time.
			expect(await alex.evaluate(() => localStorage.getItem("yard:feedback-make-split"))).toBe("each");
			await alex.evaluate(() => localStorage.removeItem("yard:feedback-make-split"));
			await made.getByRole("button", { name: "Open projects" }).click();
			await alex.waitForURL(/\/projects/, T);
		}),
		180_000,
	);

	test(
		"one per entry says how far it is, and when one cannot be made, says how many failed and keeps only that entry in the dialog to try again",
		journey("feedback-each-failure", () => [alex], async () => {
			const titles = ["Undo for bulk rename", "Bulk rename fails on emoji", "Preview names before renaming"];
			for (const title of titles) await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const entry = (title: string) => view.locator("[data-feedback-entry]", { hasText: title });
			for (const title of titles) {
				await entry(title).waitFor(T);
				await entry(title).getByRole("checkbox").click();
			}
			await view.locator("[data-feedback-selection-bar='3']").waitFor(T);
			// The first project is slowed down so its progress can be read; the second is refused by the server.
			let creates = 0;
			const containers = /\/v1\/workspaces\/[^/]+\/containers$/;
			await alex.route(containers, async (route) => {
				if (route.request().method() !== "POST") return route.fallback();
				creates++;
				if (creates === 1) {
					await new Promise((resolve) => setTimeout(resolve, 1500));
					return route.fallback();
				}
				if (creates === 2) return route.fulfill({ status: 500, json: { error: "The runner said no.", code: "test_refused" } });
				return route.fallback();
			});
			try {
				await view.locator("[data-feedback-selection-bar]").getByRole("button", { name: "New project" }).click();
				const dialog = alex.locator("[data-feedback-make-dialog]");
				await dialog.waitFor(T);
				await dialog.locator("[data-feedback-make-split]").getByRole("radio", { name: "One per entry" }).click();
				await alex.locator("[data-feedback-make-dialog='each']").waitFor(T);
				await dialog.locator("[data-composer-submit]").click();
				// While the first is made, the button says how far it is.
				await dialog.locator("[data-composer-submit]", { hasText: "Making 1 of 3…" }).waitFor(T);
				await toast(alex, "2 of 3 projects made; 1 failed").waitFor({ timeout: 60_000 });
				// The dialog stays, with only the entry that failed: nothing to split any more.
				await alex.locator("[data-feedback-make-count='1']").waitFor(T);
				expect(await dialog.locator("[data-feedback-make-split]").count()).toBe(0);
				const failed = (await dialog.locator("[data-composer-chip='feedback']").innerText()).trim();
				expect(titles.filter((title) => failed.includes(title)).length).toBe(1);
				expect(await dialog.locator("[data-composer-text]").inputValue()).toContain(titles.find((title) => failed.includes(title))!);
			} finally {
				await alex.unroute(containers);
			}
			// Sent again, it is made, and the dialog closes.
			const dialog = alex.locator("[data-feedback-make-dialog]");
			await dialog.locator("[data-composer-submit]").click();
			await toast(alex, /Project ".+" made/).waitFor(T);
			await dialog.waitFor({ state: "detached", ...T });
			const listed = await until("each entry lists one project", entriesOf, (list) => titles.every((title) => list.find((e) => e.title === title)?.made.length === 1));
			expect(new Set(titles.map((title) => listed.find((e) => e.title === title)!.made[0]!.id)).size).toBe(3);
			await alex.evaluate(() => localStorage.removeItem("yard:feedback-make-split"));
		}),
		180_000,
	);

	test(
		"Select all, then the selection is marked done and archived together, and each entry says who marked it",
		journey("feedback-bulk", () => [alex], async () => {
			const titles = ["Shortcut to the inbox", "Sort by status", "Undo an archive"];
			for (const title of titles) await e2e.api("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback`, { json: { kind: "feature", title } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const entry = (title: string) => view.locator("[data-feedback-entry]", { hasText: title });
			await entry(titles[0]!).waitFor(T);
			// Every state, so entries marked done stay in the list.
			await view.getByRole("tablist", { name: "Filter by state" }).getByRole("tab", { name: /^All/ }).click();
			await view.locator("[data-feedback-states='all']").waitFor(T);
			const total = await view.locator("[data-feedback-entry]").count();

			await view.locator("[data-feedback-select-all]").getByRole("checkbox").click();
			const bar = view.locator(`[data-feedback-selection-bar='${total}']`);
			await bar.waitFor(T);
			// Untick all but the three, so the rest of the inbox is left alone.
			for (const other of await view.locator("[data-feedback-entry]").all()) {
				const text = (await other.textContent()) ?? "";
				if (!titles.some((t) => text.includes(t))) await other.getByRole("checkbox").click();
			}
			const three = view.locator("[data-feedback-selection-bar='3']");
			await three.waitFor(T);
			await three.getByRole("button", { name: "Mark done" }).click();
			await toast(alex, "3 entries marked done").waitFor(T);
			for (const title of titles) {
				await view.locator("[data-feedback-entry='done']", { hasText: title }).waitFor(T);
				expect(await entry(title).locator("[data-feedback-status-by='person']").textContent()).toContain("Done by Alex Kim");
			}

			await three.getByRole("button", { name: "Archive" }).click();
			await toast(alex, "3 entries archived").waitFor(T);
			for (const title of titles) await entry(title).waitFor({ state: "detached", ...T });
			expect(await view.locator("[data-feedback-selection-bar]").count()).toBe(0);

			// The toast's Undo puts the three back in the inbox, still done by Alex.
			await toast(alex, "3 entries archived").getByRole("button", { name: "Undo" }).click();
			await toast(alex, "Undone").waitFor(T);
			const { entries } = await e2e.api<{ entries: { title: string; status: string; statusBy: { name: string } | null }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/feedback?archived=false`);
			for (const title of titles) expect(entries.find((e) => e.title === title)).toMatchObject({ status: "done", statusBy: { name: "Alex Kim" } });
		}),
		120_000,
	);

	test(
		"Delete asks nothing: the entry collapses to a removed row with Undo in its place, Undo puts it back where it was without deleting it, and once the Undo is no longer offered it is deleted; an archive is taken back with Ctrl Z",
		journey("feedback-removed", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const titles = ["Removed first", "Removed middle", "Removed last"];
			for (const title of titles) await e2e.api("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "feature", title } });
			const deletes: string[] = [];
			alex.on("request", (request) => {
				if (request.method() === "DELETE" && request.url().includes("/v1/feedback-entries/")) deletes.push(request.url());
			});
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const entry = (title: string) => view.locator("[data-feedback-entry]", { hasText: title });
			await entry(titles[2]!).waitFor(T);
			await view.getByRole("tablist", { name: "Filter by state" }).getByRole("tab", { name: /^All/ }).click();
			await view.locator("[data-feedback-states='all']").waitFor(T);
			// The list's rows in order: these entries by title, and "removed" for a removed row.
			const order = async () =>
				(await view.locator("[data-feedback-entries] > li").evaluateAll((rows, names) => rows.map((row) => (row.hasAttribute("data-feedback-removed") ? "removed" : (names.find((n) => row.textContent?.includes(n)) ?? ""))), titles)).filter(Boolean);
			const before = await order();

			// Delete, without a dialog: a removed row stands where the entry was, its Undo has the focus.
			await entry(titles[1]!).getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Delete", exact: true }).click();
			expect(await alex.getByRole("dialog").count()).toBe(0);
			const removed = view.locator("[data-feedback-removed]", { hasText: `"${titles[1]}" deleted` });
			await removed.waitFor(T);
			await entry(titles[1]!).waitFor({ state: "detached", ...T });
			expect(await order()).toEqual(before.map((t) => (t === titles[1] ? "removed" : t)));
			await until("Undo has the focus", () => alex.evaluate(() => document.activeElement?.hasAttribute("data-removed-undo") ?? false), Boolean, T.timeout);
			expect(await removed.getByRole("button", { name: /^Undo/ }).getAttribute("aria-keyshortcuts")).toBe("Control+Z");

			// Undo: back in its place, and nothing was deleted.
			await removed.getByRole("button", { name: /^Undo/ }).click();
			await entry(titles[1]!).waitFor(T);
			await removed.waitFor({ state: "detached", ...T });
			expect(await order()).toEqual(before);
			expect(deletes).toEqual([]);

			// Deleted again and left: once the 10 s are over the row closes and the entry is deleted on the server.
			await entry(titles[1]!).getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Delete", exact: true }).click();
			await removed.waitFor(T);
			// The pointer off the list: pointing at the row would hold its time. Undo's own focus does not.
			await alex.mouse.move(0, 0);
			await removed.waitFor({ state: "detached", timeout: 15_000 });
			await until("the delete is sent", () => deletes.length, (n) => n === 1, T.timeout);
			await alex.reload();
			await entry(titles[2]!).waitFor(T);
			expect(await entry(titles[1]!).count()).toBe(0);
			expect((await entriesOf()).some((e) => e.title === titles[1])).toBe(false);

			// With less motion asked for, nothing in the list animates: the entry is replaced at once, the bar stands still.
			await alex.emulateMedia({ reducedMotion: "reduce" });
			await entry(titles[0]!).getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Delete", exact: true }).click();
			const still = view.locator("[data-feedback-removed]", { hasText: `"${titles[0]}" deleted` });
			await still.waitFor(T);
			expect(await entry(titles[0]!).count()).toBe(0);
			expect(await still.locator("[data-removed-bar]").evaluate((bar) => getComputedStyle(bar).animationName)).toBe("none");
			expect(await alex.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest("[data-feedback-entries]")).length)).toBe(0);
			await still.getByRole("button", { name: /^Undo/ }).click();
			await entry(titles[0]!).waitFor(T);
			expect(await still.count()).toBe(0);
			await alex.emulateMedia({ reducedMotion: "no-preference" });

			// Archived: a removed row that says so, and Ctrl Z takes the archive back.
			await entry(titles[2]!).getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Archive", exact: true }).click();
			const archived = view.locator("[data-feedback-removed]", { hasText: `"${titles[2]}" archived` });
			await archived.waitFor(T);
			await entry(titles[2]!).waitFor({ state: "detached", ...T });
			await alex.keyboard.press("Control+z");
			await archived.waitFor({ state: "detached", ...T });
			await entry(titles[2]!).waitFor(T);
			expect((await entriesOf()).find((e) => e.title === titles[2])).toBeTruthy();
		}),
		120_000,
	);

	test(
		"The list sums up its states, and a state filters it: Select all ticks only what it shows",
		journey("feedback-states", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const sent: { id: string }[] = [];
			for (const title of ["Filter by state", "Done by state", "Count by state"]) sent.push(await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/feedback`, { json: { kind: "feature", title } }));
			// Two done, so one is left in the Done list once the other is marked new.
			for (const e of sent.slice(0, 2)) await e2e.api("alex", `/v1/feedback-entries/${e.id}`, { method: "PATCH", json: { status: "done" } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			await view.locator("[data-feedback-entry]", { hasText: "Count by state" }).waitFor(T);
			// The page opens on Feedback: the states count what people sent, not follow-ups.
			const { entries } = await e2e.api<{ entries: { status: string; source: string }[] }>("alex", `/v1/workspaces/${ws}/feedback?archived=false`);
			const count = (status: string) => entries.filter((e) => e.source !== "project" && (status === "all" || e.status === status)).length;
			const states = view.getByRole("tablist", { name: "Filter by state" });
			for (const [status, label] of [["all", "All"], ["new", "New"], ["seen", "Seen"], ["in_progress", "In progress"], ["done", "Done"]] as const) await states.getByRole("tab", { name: `${label} ${count(status)}` }).waitFor(T);

			await states.getByRole("tab", { name: /^Done/ }).click();
			await view.locator("[data-feedback-states='done']").waitFor(T);
			await view.locator("[data-feedback-entry]", { hasText: "Count by state" }).waitFor({ state: "detached", ...T });
			expect(await view.locator("[data-feedback-entry]").count()).toBe(count("done"));
			expect(await view.locator("[data-feedback-entry]:not([data-feedback-entry='done'])").count()).toBe(0);
			await view.locator("[data-feedback-select-all]").getByRole("checkbox").click();
			await view.locator(`[data-feedback-selection-bar='${count("done")}']`).waitFor(T);

			// Marked new, it leaves the Done list and the summary follows.
			const done = view.locator("[data-feedback-entry]", { hasText: "Filter by state" });
			await done.getByRole("button", { name: "More" }).click();
			await alex.getByRole("menu").getByRole("menuitem", { name: "Mark new" }).click();
			await done.waitFor({ state: "detached", ...T });
			await states.getByRole("tab", { name: `Done ${count("done") - 1}` }).waitFor(T);
			await view.locator(`[data-feedback-selection-bar='${count("done") - 1}']`).waitFor(T);
			await states.getByRole("tab", { name: /^All/ }).click();
			await view.locator("[data-feedback-entry='new']", { hasText: "Filter by state" }).waitFor(T);
		}),
		120_000,
	);

	test(
		"Admin, Feedback sends Yard's in-app feedback to a workspace: connect and move with a confirmation, the inbox is brought along, an entry opens in the workspace at its place and shows what was made from it, and the workspace page has no row for it",
		journey("feedback-admin", () => [admin], async () => {
			await claimAdmin();
			await e2e.api("hannah", "/v1/feedback", { json: { kind: "bug", title: "The spec page loses my place after a reload" } });
			admin = await e2e.open("alex", "/admin/feedback");
			const row = admin.locator("[data-admin-feedback-workspace='']");
			await row.getByRole("combobox", { name: "Workspace" }).click(T);
			await admin.getByRole("option", { name: /Asset library/ }).click();
			await row.locator("[data-admin-feedback-connect] button", { hasText: "Connect" }).click();
			const confirm = admin.getByRole("dialog");
			expect(await confirm.innerText()).toContain("Everyone who can open");
			expect(await confirm.innerText()).toContain("What is in this inbox now is brought along");
			await confirm.getByRole("button", { name: "Connect" }).click();
			await toast(admin, /Connected\. 1 from this inbox was brought along\./).waitFor(T);
			let connected = admin.locator(`[data-admin-feedback-workspace='${e2e.seeded.workspace!.id}']`);
			await connected.getByRole("button", { name: "Disconnect" }).waitFor(T);
			await connected.getByRole("link", { name: "Open its feedback" }).waitFor();

			// What is made from the copy in the workspace shows here, read only.
			const copy = (await entriesOf()).find((e) => e.title === "The spec page loses my place after a reload")!;
			await e2e.api("alex", `/v1/feedback-entries/${copy.id}/links`, { json: { kind: "prototype", id: "blk_from_feedback", title: copy.title } });
			await admin.reload();
			const item = admin.locator("[data-admin-feedback='inbox'] article", { hasText: copy.title });
			expect(await item.locator("[data-feedback-made='1'] [data-feedback-made-kind='prototype']").innerText()).toStartWith("Prototype");
			expect(await item.getByRole("button", { name: /Prototype|Write spec|New project/ }).count()).toBe(0);

			// Open in workspace lands on the entry, which is tagged Yard app; the page has no row for the connection.
			await item.locator("[data-feedback-open-in-workspace] a").click();
			const landed = admin.locator("[data-view='feedback'] [data-feedback-landed]");
			await landed.waitFor(T);
			expect(await landed.getAttribute("data-feedback-entry-id")).toBe(copy.id);
			expect(await landed.getAttribute("data-feedback-source")).toBe("yard");
			await admin.locator("[data-feedback-settings] button").click();
			await admin.locator("[data-feedback-dialog='settings'] [data-feedback-source-row='api']").waitFor(T);
			expect(await admin.locator("[data-feedback-source-row='yard']").count()).toBe(0);
			await admin.locator("[data-feedback-dialog='settings']").getByRole("button", { name: "Close" }).click();
			expect(await admin.locator("[data-view='feedback']").innerText()).not.toContain("admin inbox only");

			await admin.goBack();

			// Another workspace chosen while one is connected: Move here, and the dialog says where it stops arriving.
			const other = await e2e.api<{ id: string }>("alex", `/v1/orgs/${e2e.seeded.org.id}/workspaces`, { json: { name: "Billing portal", runnerId: e2e.seeded.runners.online.id } });
			await admin.reload();
			await connected.getByRole("combobox", { name: "Workspace" }).click(T);
			await admin.getByRole("option", { name: /Billing portal/ }).click();
			await connected.locator("[data-admin-feedback-connect] button", { hasText: "Move here" }).click();
			expect(await admin.getByRole("dialog").innerText()).toContain("It stops arriving in Asset library.");
			await admin.getByRole("dialog").getByRole("button", { name: "Move here" }).click();
			connected = admin.locator(`[data-admin-feedback-workspace='${other.id}']`);
			await connected.getByRole("link", { name: "Open its feedback" }).waitFor(T);
			// The item now names its copy in the new workspace, where nothing was made from it yet.
			const moved = (await e2e.api<{ entries: { id: string; title: string }[] }>("alex", `/v1/workspaces/${other.id}/feedback`)).entries.find((e) => e.title === copy.title)!;
			await admin.locator(`[data-feedback-open-in-workspace] a[href$='entry=${moved.id}']`).waitFor(T);
			expect(await admin.locator("[data-feedback-made]").count()).toBe(0);
			await connected.getByRole("button", { name: "Disconnect" }).click(T);
			await toast(admin, "Disconnected. What already arrived stays in the workspace.").waitFor(T);
			await admin.locator("[data-admin-feedback-workspace='']").waitFor(T);
			expect(await admin.locator("[data-feedback-open-in-workspace]").count()).toBe(0);
			await admin.context().close();
		}),
		120_000,
	);

	test(
		"a closed project's follow-ups arrive as entries naming it, the source filter shows them apart, and its report links to them",
		journey("feedback-follow-ups", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const created = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Export over 10 MB", instructions: "Export over 10 MB. Write down what was found.", blockIds: [], repos: [] } });
			await until("the draft of Export over 10 MB", () => e2e.api<{ status: string; agentState: string }>("alex", `/v1/containers/${created.id}`), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			const home = dirname([...new Glob(`**/${created.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!);
			mkdirSync(join(home, ".yard"), { recursive: true });
			writeFileSync(join(home, ".yard", "report.md"), ["# Export over 10 MB", "", "## Summary", "", "Exports of any size work now.", "", "## Follow-ups", "", "- **Resume a broken upload**: an upload cut off half way starts again from zero (`apps/web/src/lib/upload.ts`).", "- **Progress in the tab title**: show the percentage while an export runs.", ""].join("\n"));
			// The runner reads the report while the project's page is open.
			alex = await e2e.open("alex", `/:org/w/:workspace/c/${created.slug}`);
			await until("the report is read", () => e2e.api<{ reportAt: string | null }>("alex", `/v1/containers/${created.id}`), (c) => c.reportAt !== null, 30_000);

			await e2e.api("alex", `/v1/containers/${created.id}/close?force=true`, { method: "POST" });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const view = alex.locator("[data-view='feedback'][data-feedback-loaded='true']");
			const followUps = view.locator("[data-feedback-entry][data-feedback-source='project']");
			// The page opens on Feedback: what people sent, without the follow-ups.
			const sources = view.locator("[data-feedback-sources-filter]");
			await view.locator("[data-feedback-sources-filter='feedback']").waitFor(T);
			expect(await followUps.count()).toBe(0);
			await sources.getByRole("tab", { name: /^Follow-ups ?2$/ }).click();
			await followUps.first().waitFor(T);
			expect(await followUps.count()).toBe(2);
			const resume = followUps.filter({ hasText: "Resume a broken upload" });
			expect(await resume.locator("[data-feedback-meta]").innerText()).toMatch(/^Follow-up · /);
			expect(await resume.innerText()).toContain("apps/web/src/lib/upload.ts");
			const from = resume.locator("[data-feedback-from='project'] a");
			expect(await from.innerText()).toBe("Export over 10 MB");
			expect(await from.getAttribute("href")).toContain(`/c/${created.slug}`);

			// The source tabs: only follow-ups, then only what people sent, then both.
			await until("only follow-ups are listed", () => view.locator("[data-feedback-entry]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-feedback-source"))), (all) => all.length === 2 && all.every((s) => s === "project"));
			if (process.env.REPORT_SHOTS) await alex.screenshot({ path: join(process.env.REPORT_SHOTS, "feedback-follow-ups.png") });
			await sources.getByRole("tab", { name: /^Feedback/ }).click();
			await until("no follow-up is listed", () => followUps.count(), (n) => n === 0);
			await sources.getByRole("tab", { name: /^All/ }).click();
			await followUps.first().waitFor(T);

			// The closed project's report links each follow-up to its entry, which the Feedback page lands on.
			await from.click();
			const link = alex.locator("[data-project-card='report'] [data-report-follow-up='Resume a broken upload'] [data-report-follow-up-entry]");
			await link.waitFor(T);
			expect(await link.innerText()).toBe("In Feedback");
			if (process.env.REPORT_SHOTS) await alex.locator("[data-project-card='report']").screenshot({ path: join(process.env.REPORT_SHOTS, "report-closed-follow-ups.png") });
			await link.click();
			await view.locator("[data-feedback-entry][data-feedback-landed]").filter({ hasText: "Resume a broken upload" }).waitFor(T);
		}),
		120_000,
	);

	test(
		"the Feedback button opens on Feedback, sends a problem with details and no title, then opens on Feedback again; a draft closed with text in it keeps its kind",
		journey("feedback-button", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace/feedback")}`);
			const open = async () => {
				await alex.locator("[data-account-menu]").first().click();
				await alex.locator("[data-account-item='feedback']").click();
				const dialog = alex.locator("[data-dialog='feedback']");
				await dialog.waitFor(T);
				return dialog;
			};
			const kindOf = (dialog: Awaited<ReturnType<typeof open>>) => dialog.getByRole("tab", { selected: true }).innerText();
			let dialog = await open();
			expect(await kindOf(dialog)).toBe("Feedback");
			await dialog.getByRole("tab", { name: "Problem" }).click();
			expect(await dialog.getByRole("button", { name: "Send" }).isDisabled()).toBe(true);
			await dialog.getByLabel("Details").fill("The canvas zoom jumps with each wheel notch.");
			// Closed by accident with text in it: the kind stays.
			await dialog.getByRole("button", { name: "Cancel" }).click();
			dialog = await open();
			expect(await kindOf(dialog)).toBe("Problem");
			await dialog.getByRole("button", { name: "Send" }).click();
			await toast(alex, "Feedback sent. Thanks.").waitFor(T);
			dialog = await open();
			expect(await kindOf(dialog)).toBe("Feedback");
			await dialog.getByRole("button", { name: "Cancel" }).click();
		}),
		60_000,
	);
});
