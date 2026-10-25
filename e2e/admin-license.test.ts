import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { type E2E, snapshotFailure, startE2E } from "./harness.ts";

let e2e: E2E;
beforeAll(async () => {
	e2e = await startE2E();
}, 120_000);
afterAll(() => e2e?.stop());

/** Where the journey's pictures go when `E2E_SHOTS` names a folder (the screenshots of a change). */
const SHOTS = process.env.E2E_SHOTS;

/** Alex claims the instance with the code the API prints to its console (it runs in this process). */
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

describe("free licenses", () => {
	test("an admin gives Sam a license for 3 months under People, then takes it back", async () => {
		await claimAdmin();
		const page = await e2e.open("alex", "/admin/users");
		try {
			const row = page.locator("[data-admin-user='sam@northport.dev']");
			await row.getByRole("button", { name: "Give license" }).click();
			const dialog = page.locator("[data-admin-license-dialog]");
			await dialog.getByRole("tab", { name: "3 months" }).click();
			await dialog.getByText(/Until .*, then it ends on its own/).waitFor();
			if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-license-dialog.png` });
			await dialog.getByRole("button", { name: "Give license" }).click();
			await dialog.waitFor({ state: "detached" });

			// The row says so, and Sam holds it: free, ending in about three months.
			await row.getByText(/^Free license until /).waitFor();
			if (SHOTS) await page.locator("[data-admin-users]").screenshot({ path: `${SHOTS}/admin-license-row.png` });
			const mine: { licenses: { free: boolean; expiresAt: string | null; status: string }[] } = await e2e.api("sam", "/v1/me/license");
			const given = mine.licenses.find((l) => l.free && l.status !== "ended");
			expect(given?.expiresAt).toBeTruthy();
			expect(new Date(given!.expiresAt!).getTime() - Date.now()).toBeGreaterThan(80 * 86_400_000);

			// Taking it back is in the same dialog, so the row keeps one license button.
			await row.getByRole("button", { name: "Change license" }).click();
			if (SHOTS) {
				await page.screenshot({ path: `${SHOTS}/admin-license-change.png` });
				await page.setViewportSize({ width: 390, height: 844 });
				await page.screenshot({ path: `${SHOTS}/admin-license-change-phone.png` });
			}
			await dialog.getByRole("button", { name: "Take back license" }).click();
			await dialog.waitFor({ state: "detached" });
			await row.getByRole("button", { name: "Give license" }).waitFor();
			expect(await row.getByText(/^Free license/).count()).toBe(0);
			const after: { licenses: { free: boolean; status: string }[] } = await e2e.api("sam", "/v1/me/license");
			expect(after.licenses.some((l) => l.free && l.status !== "ended")).toBe(false);
		} catch (err) {
			await snapshotFailure("admin-license", [page]);
			throw err;
		} finally {
			await page.context().close();
		}
	}, 120_000);
});
