import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { type E2E, snapshotFailure, startE2E, verifyEmail } from "./harness.ts";

/**
 * Two-step sign-in: the authenticator app (set up with the QR code's key, a code computed here as an app would),
 * a recovery code that works once, and passkeys made and used with Chromium's virtual authenticator.
 * One person, one journey; later tests build on earlier ones.
 */
let e2e: E2E;
let context: BrowserContext;
let page: Page;
let secret = "";
let recoveryCodes: string[] = [];
const EMAIL = "rin@northport.dev";
const PASSWORD = "a long enough password";
const T = { timeout: 15_000 };

beforeAll(async () => {
	e2e = await startE2E();
	const res = await fetch(`${e2e.apiUrl}/v1/auth/signup`, { method: "POST", headers: { origin: e2e.baseUrl, "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, name: "Rin Sato", password: PASSWORD }) });
	if (!res.ok) throw new Error(`signup ${res.status}`);
	await verifyEmail(e2e, EMAIL, res.headers.get("set-cookie")!.split(";")[0]!);
	context = await e2e.browser.newContext({ viewport: { width: 1440, height: 900 } });
	page = await context.newPage();
	page.on("console", (msg) => msg.type() === "error" && e2e.errors.push(`rin: ${msg.text()}`));
	page.on("pageerror", (err) => e2e.errors.push(`rin: ${String(err)}`));
	// A passkey needs an authenticator: Chromium's virtual one, with a fingerprint that always matches.
	const cdp = await context.newCDPSession(page);
	await cdp.send("WebAuthn.enable");
	await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
	await signInWithPassword();
	await page.waitForURL((url) => !url.pathname.startsWith("/signin"), T);
}, 120_000);
afterAll(() => e2e?.stop());

/** RFC 4648 base32, as authenticator apps read the key. */
function base32(text: string): Buffer {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
	let bits = "";
	for (const char of text.replace(/[\s=]/g, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
	const bytes: number[] = [];
	for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
	return Buffer.from(bytes);
}

/** RFC 6238: the code an authenticator app shows for this 30-second step. */
function totp(key: string, step = Math.floor(Date.now() / 30_000)): string {
	const counter = Buffer.alloc(8);
	counter.writeBigUInt64BE(BigInt(step));
	const mac = createHmac("sha1", base32(key)).update(counter).digest();
	const offset = mac[mac.length - 1]! & 0xf;
	return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

let lastStep = -1;
/** A code from a step that has not been used yet: a code is accepted once, so a second sign-in waits for the next one. */
async function freshCode(): Promise<string> {
	while (Math.floor(Date.now() / 30_000) <= lastStep) await new Promise((r) => setTimeout(r, 250));
	lastStep = Math.floor(Date.now() / 30_000);
	return totp(secret, lastStep);
}

async function signInWithPassword() {
	await page.goto(`${e2e.baseUrl}/signin`);
	await page.fill("form[data-page='signin'] input[name='email']", EMAIL);
	await page.fill("form[data-page='signin'] input[name='password']", PASSWORD);
	await page.click("form[data-page='signin'] button[type='submit']");
}

async function signOut() {
	await page.goto(`${e2e.baseUrl}/account`);
	await page.getByRole("button", { name: "Sign out" }).click();
	await page.waitForURL((url) => url.pathname === "/signin" || url.pathname === "/", T);
}

async function typeCode(code: string) {
	await page.locator("[data-page='signin-code'] input").first().click();
	await page.keyboard.type(code);
}

const signedIn = () => page.waitForURL((url) => !url.pathname.startsWith("/signin"), T);

describe("two-step sign-in", () => {
	test("the authenticator app is set up from its QR code's key and confirmed with a code; recovery codes are shown once", async () => {
		try {
			await page.goto(`${e2e.baseUrl}/account/security`);
			await page.waitForSelector("[data-totp='off']", T);
			await page.click("[data-totp] button:has-text('Set up')");
			await page.waitForSelector("[data-totp-setup] [data-qr] svg path", T);
			secret = (await page.locator("[data-totp-secret]").innerText()).replace(/\s+/g, "");
			expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
			// A wrong code is refused; the app's code turns it on.
			await page.locator("[data-totp-setup] input").first().click();
			await page.keyboard.type(totp(secret) === "000000" ? "111111" : "000000");
			await page.waitForSelector("[data-totp-setup] >> text=That code is not right", T);
			await page.locator("[data-totp-setup] input").first().click();
			await page.keyboard.type(await freshCode());
			await page.waitForSelector("[data-recovery-codes]", T);
			recoveryCodes = await page.locator("[data-recovery-code]").allInnerTexts();
			expect(recoveryCodes.length).toBeGreaterThanOrEqual(6);
			await page.click("[data-recovery-codes] button:has-text('I saved them')");
			await page.waitForSelector("[data-totp='on']", T);
			expect(await page.locator("[data-recovery-codes]").count()).toBe(0);
		} catch (err) {
			await snapshotFailure("security-totp-setup", [page]);
			throw err;
		}
	}, 60_000);

	test("signing in then asks for the code, and a recovery code works once", async () => {
		try {
			await signOut();
			await signInWithPassword();
			await page.waitForSelector("[data-page='signin-code'][data-method='totp']", T);
			await typeCode(await freshCode());
			await signedIn();

			await signOut();
			await signInWithPassword();
			await page.waitForSelector("[data-page='signin-code']", T);
			await page.click("text=Use a recovery code");
			await page.fill("[data-page='signin-code'] input[name='recovery-code']", recoveryCodes[0]!);
			await page.click("[data-page='signin-code'] button[type='submit']");
			await signedIn();

			// The same recovery code a second time is refused.
			await signOut();
			await signInWithPassword();
			await page.waitForSelector("[data-page='signin-code']", T);
			await page.click("text=Use a recovery code");
			await page.fill("[data-page='signin-code'] input[name='recovery-code']", recoveryCodes[0]!);
			await page.click("[data-page='signin-code'] button[type='submit']");
			await page.waitForSelector("[data-page='signin-code'] >> text=That code is not right", T);
			expect(new URL(page.url()).pathname).toBe("/signin");
			await page.fill("[data-page='signin-code'] input[name='recovery-code']", recoveryCodes[1]!);
			await page.click("[data-page='signin-code'] button[type='submit']");
			await signedIn();
		} catch (err) {
			await snapshotFailure("security-totp-signin", [page]);
			throw err;
		}
	}, 120_000);

	test("a passkey is added on this device, and signs in without a password", async () => {
		try {
			await page.goto(`${e2e.baseUrl}/account/security`);
			await page.waitForSelector("[data-passkey-list]", T);
			await page.click("button:has-text('Add a passkey')");
			await page.fill("input[name='passkey-name']", "Test laptop");
			await page.click("[data-passkey-new] button:has-text('Create passkey')");
			await page.waitForSelector("[data-passkey='Test laptop']", T);
			await page.waitForSelector("[data-passkey='Test laptop'] >> text=not used yet", T);

			await signOut();
			await page.goto(`${e2e.baseUrl}/signin`);
			await page.click("button:has-text('Sign in with a passkey')");
			await signedIn();
			await page.goto(`${e2e.baseUrl}/account/security`);
			await page.waitForSelector("[data-passkey='Test laptop'] >> text=last used just now", T);

			// After the password, the passkey can be the second step instead of the code.
			await signOut();
			await signInWithPassword();
			await page.waitForSelector("[data-page='signin-code']", T);
			await page.click("button:has-text('Use a passkey')");
			await signedIn();
		} catch (err) {
			await snapshotFailure("security-passkey", [page]);
			throw err;
		}
	}, 90_000);

	test("the authenticator app can be turned off with a code; a passkey can be removed", async () => {
		try {
			await page.goto(`${e2e.baseUrl}/account/security`);
			await page.click("[data-totp='on'] button:has-text('Turn off')");
			await page.fill("[role='dialog']:not([aria-label='Account settings']) input[name='disable-code']", await freshCode());
			await page.click("[role='dialog']:not([aria-label='Account settings']) button[type='submit']");
			await page.waitForSelector("[data-totp='off']", T);
			await page.click("[data-passkey='Test laptop'] button:has-text('Remove')");
			await page.click("[role='dialog']:not([aria-label='Account settings']) button:has-text('Remove')");
			await page.waitForSelector("[data-passkey-list] >> text=No passkeys yet", T);
			// Back to a password alone.
			await signOut();
			await signInWithPassword();
			await signedIn();
		} catch (err) {
			await snapshotFailure("security-off", [page]);
			throw err;
		}
	}, 90_000);
});

test("none of these pages logged an error", () => {
	// Refused codes are 4xx answers the page handles; the browser logs them as failed resources.
	expect(e2e.errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});
