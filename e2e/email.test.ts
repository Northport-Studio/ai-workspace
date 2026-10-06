import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type E2E, snapshotFailure, startE2E, until } from "./harness.ts";

/**
 * Account → Email: a switch is saved at once and survives a reload; the unsubscribe link in an activity email
 * works signed out, and a tampered one changes nothing.
 */
let e2e: E2E;
const T = { timeout: 15_000 };
type Prefs = Record<string, boolean>;

beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

describe("email preferences", () => {
	test("a switch on Account → Email persists across a reload", async () => {
		const page = await e2e.open("alex", "/account/email");
		try {
			const row = page.locator("[data-email-category='comments'] [role='switch']");
			await row.waitFor(T);
			expect(await row.getAttribute("aria-checked")).toBe("false");
			expect(await page.locator("[data-email-category='security'] [role='switch']").getAttribute("aria-checked")).toBe("true");
			await row.click();
			await until("saved", () => e2e.api<Prefs>("alex", "/v1/auth/email-preferences"), (p) => p.comments === true);
			await page.reload();
			await page.waitForSelector("[data-email-category='comments'] [role='switch'][aria-checked='true']", T);
		} catch (err) {
			await snapshotFailure("email-settings", [page]);
			throw err;
		}
	}, 60_000);

	test("the unsubscribe link in an email turns the category off, signed out; a tampered one does not", async () => {
		await e2e.api("alex", "/v1/auth/email-preferences", { method: "PUT", json: { comments: true } });
		await e2e.api("hannah", `/v1/workspaces/${e2e.seeded.workspace!.id}/comments`, { method: "POST", json: { anchor: { kind: "block", blockId: "blk_email" }, body: "@alex have a look" } });
		const outbox = await fetch(`${e2e.apiUrl}/v1/test/outbox?to=alex@northport.dev`, { headers: { origin: e2e.baseUrl } });
		const { messages } = (await outbox.json()) as { messages: { kind: string; text: string; html?: string }[] };
		const mail = messages.filter((m) => m.kind === "activity").at(-1)!;
		const link = mail.text.match(/Unsubscribe from these emails: (\S+)/)![1]!;
		const url = new URL(link);
		const page = await e2e.open(null, `${url.pathname}${url.search.replace(/t=[^&]+/, "t=tampered")}`);
		try {
			await page.waitForSelector("[data-page='unsubscribe'][data-status='invalid']", T);
			expect((await e2e.api<Prefs>("alex", "/v1/auth/email-preferences")).comments).toBe(true);
			await page.goto(`${e2e.baseUrl}${url.pathname}${url.search}`);
			await page.waitForSelector("[data-page='unsubscribe'][data-status='done'] >> text=mentions and replies", T);
			expect((await e2e.api<Prefs>("alex", "/v1/auth/email-preferences")).comments).toBe(false);
		} catch (err) {
			await snapshotFailure("email-unsubscribe", [page]);
			throw err;
		}
	}, 60_000);
});

test("none of these pages logged an error", () => {
	// The tampered link is a 400 the page handles; the browser logs it as a failed resource.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
