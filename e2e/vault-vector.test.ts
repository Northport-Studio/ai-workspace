/**
 * The vault construction gives the same bytes in Chromium as in Bun: the browser seals what runners open.
 * Bundles `packages/shared/src/vault` for the browser, runs the published test vector in a page and compares
 * it with the vector (which `packages/shared/src/vault/vault.test.ts` checks in Bun). No stack is needed.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { VAULT_TEST_VECTOR } from "../packages/shared/src/vault/vector.ts";
import { browserPath, smallDevShm } from "./harness.ts";

let browser: Browser;
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
	const entry = join(import.meta.dir, "..", "packages/shared/src/vault/browser-vector.ts");
	const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
	if (!built.success) throw new Error(built.logs.join("\n"));
	const script = await built.outputs[0]!.text();
	// A localhost page is a secure context, which WebCrypto needs.
	server = Bun.serve({
		port: 0,
		fetch: (req) =>
			new URL(req.url).pathname === "/vector.js"
				? new Response(script, { headers: { "content-type": "text/javascript" } })
				: new Response('<!doctype html><script type="module" src="/vector.js"></script>', { headers: { "content-type": "text/html" } }),
	});
	browser = await chromium.launch({ executablePath: browserPath(), args: ["--no-sandbox", "--disable-gpu", ...(smallDevShm() ? ["--disable-dev-shm-usage"] : [])] });
});

afterAll(async () => {
	await browser?.close();
	server?.stop(true);
});

test("Chromium seals and opens the vault test vector exactly as Bun does", async () => {
	const page = await browser.newPage();
	await page.goto(`http://localhost:${server.port}/`);
	const out = await page.waitForFunction(() => (globalThis as { vaultVector?: unknown }).vaultVector, undefined, { timeout: 20_000 }).then((h) => h.jsonValue());
	expect(out).toEqual({ envelope: VAULT_TEST_VECTOR.envelope, opened: VAULT_TEST_VECTOR.plaintext, recipientPublic: VAULT_TEST_VECTOR.recipientPublic });
});
