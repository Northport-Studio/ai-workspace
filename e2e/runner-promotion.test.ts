import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, toast } from "./helpers.ts";

/**
 * Promoting a runner to official (docs/runner.md, Promoting a runner): an instance admin submits the org's live runner
 * from its settings ("Make official"), confirms it themselves in Admin → Runners, and the runner reconnects as an
 * official one with its workspace still on it (a file and an agent turn go through it). Its Hosting there is official
 * hosting, with the full settings. A personal runner is submitted from the same tab and the request withdrawn.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 30_000 };
const DIALOG = "[data-dialog='runner-settings']";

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

type AdminRunners = { runners: { id: string; kind: string; online: boolean; workspaceCount: number; org: unknown }[] };

describe("promoting a runner", () => {
	test(
		"an instance admin submits the org's runner, confirms it themselves, and it reconnects as official with its workspace",
		journey("runner-promotion", () => [alex], async () => {
			const id = e2e.seeded.runners.online.id;
			// Not an instance admin yet: the tab is not offered.
			alex = await e2e.open("alex", "/:org");
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${id}&runner-tab=general`, { waitUntil: "domcontentloaded" });
			await alex.locator(`${DIALOG} [data-runner-glance]`).waitFor(T);
			expect(await alex.locator("#runner-settings-tab-official").count()).toBe(0);

			await claimAdmin();
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${id}&runner-tab=official`, { waitUntil: "domcontentloaded" });
			const tab = alex.locator(`${DIALOG}[data-runner-settings-tab='official']`);
			await tab.getByRole("button", { name: /Submit .* for confirmation/ }).waitFor(T);
			await tab.getByLabel("Note for the confirming admin").fill("Our GPU box, for everyone");
			await keepShot(alex, "promotion-make-official");
			await tab.getByRole("button", { name: /Submit .* for confirmation/ }).click();
			await toast(alex, "waits for confirmation in Admin → Computers").waitFor(T);
			await tab.locator("[data-promotion-open]").waitFor(T);
			await keepShot(alex, "promotion-waiting");

			// Admin → Runners: the request, reviewed and confirmed by the one who submitted it.
			await alex.locator("[data-promotion-admin-link] a").click();
			const request = alex.locator("[data-promotion-request='northport-gpu-01']");
			await request.waitFor(T);
			expect(await request.innerText()).toContain("Our GPU box, for everyone");
			await keepShot(alex, "promotion-requests");
			await request.getByRole("button", { name: "Review" }).click();
			const confirm = alex.locator("[data-promotion-confirm='northport-gpu-01']");
			await confirm.waitFor(T);
			expect(await confirm.innerText()).toContain("You submitted this");
			expect(await confirm.locator("[data-preview-workspaces]").innerText()).toContain("1 workspace stays on it: Northport (1)");
			await keepShot(alex, "promotion-confirm");
			await alex.getByRole("button", { name: "Make official" }).click();
			await toast(alex, "is official now").waitFor(T);
			await alex.locator("[data-promotion-requests]").waitFor({ state: "detached", ...T });

			// The link was dropped with a code it reconnects on: it comes back as an official runner, its workspace still on it.
			const row = await until(
				"the runner is back online as an official runner",
				async () => (await e2e.api<AdminRunners>("alex", "/v1/admin/runners")).runners.find((r) => r.id === id),
				(r) => !!r && r.kind === "official" && r.online && r.org === null,
				60_000,
			);
			expect(row!.workspaceCount).toBe(1);

			// Its workspace keeps working there: a file through the runner, and an agent turn.
			const ws = e2e.seeded.workspace!.id;
			await e2e.api("alex", `/v1/workspaces/${ws}/fs/file?scope=workspace&path=promoted.txt`, { method: "PUT", json: { content: "still here" } });
			expect((await e2e.api<{ content: string }>("alex", `/v1/workspaces/${ws}/fs/file?scope=workspace&path=promoted.txt`)).content).toBe("still here");
			const chat = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/chat?container=${e2e.seeded.container!.id}`);
			const said = "Still here after the promotion.";
			await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: `@@say ${said}`, provider: "fake" } });
			// The message itself holds the words once; the agent's answer is the second time.
			await until("the agent answers on the official runner", async () => JSON.stringify(await e2e.api("alex", `/v1/chats/${chat.id}`)).split(said).length - 1, (n) => n >= 2, 60_000);

			await alex.reload({ waitUntil: "domcontentloaded" });
			const listed = alex.locator(`[data-admin-runners] [data-runner='northport-gpu-01']`);
			await listed.waitFor(T);

			// Its Hosting in Admin → Runners is official hosting: the full settings, with the cap per organization.
			await listed.getByRole("button", { name: "Hosting" }).click();
			const hosting = alex.locator("[data-runner-hosting-settings]");
			await hosting.waitFor(T);
			expect(await hosting.innerText()).toContain("Official hosting");
			await hosting.getByLabel("Turn hosting on").click();
			await hosting.locator("[data-hosting-max-per-org]").waitFor(T);
			await keepShot(alex, "promotion-official-hosting");

			// A personal runner of the instance admin: the same tab submits it, and Withdraw takes the request back.
			const personal = await e2e.api<{ runner: { id: string } }>("alex", "/v1/me/runners", { json: { name: "alex-laptop" } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org")}?runner=${personal.runner.id}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[role='dialog']:has([data-runner-setup]) button:text-is('Settings')").click();
			await alex.locator("#runner-settings-tab-official").click();
			const mine = alex.locator(`${DIALOG}[data-runner-settings-tab='official']`);
			await mine.getByRole("button", { name: "Submit alex-laptop for confirmation" }).click();
			await toast(alex, "alex-laptop waits for confirmation").waitFor(T);
			const open = await e2e.api<{ promotions: { runner: { id: string }; from: { scope: string } }[] }>("alex", "/v1/admin/runner-promotions");
			expect(open.promotions.find((p) => p.runner.id === personal.runner.id)?.from.scope).toBe("personal");
			await mine.getByRole("button", { name: "Withdraw" }).click();
			await toast(alex, "Withdrew the request for alex-laptop").waitFor(T);
			await mine.getByRole("button", { name: "Submit alex-laptop for confirmation" }).waitFor(T);
			expect((await e2e.api<{ promotions: unknown[] }>("alex", "/v1/admin/runner-promotions")).promotions).toEqual([]);
		}),
		180_000,
	);
});
