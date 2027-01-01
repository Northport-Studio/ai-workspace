// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { installKind, isIos, quiet } from "./install.svelte.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

test("Add to home screen: never once installed, the browser's offer first, the steps on an iPhone or iPad", () => {
	expect(installKind({ standalone: true, prompt: true, ios: false })).toBeNull();
	expect(installKind({ standalone: false, prompt: true, ios: false })).toBe("prompt");
	expect(installKind({ standalone: false, prompt: false, ios: true })).toBe("ios");
	expect(installKind({ standalone: false, prompt: false, ios: true, inAppBrowser: true })).toBeNull();
	expect(installKind({ standalone: false, prompt: false, ios: false })).toBeNull();
	expect(isIos(IPHONE)).toBe(true);
	expect(isIos(IPAD, 5)).toBe(true);
	expect(isIos(IPAD, 0)).toBe(false);
});

test("Not now holds for 30 days", () => {
	const now = Date.UTC(2026, 11, 30);
	expect(quiet(null, now)).toBe(false);
	expect(quiet(String(now - 29 * 86_400_000), now)).toBe(true);
	expect(quiet(String(now - 31 * 86_400_000), now)).toBe(false);
	expect(quiet("junk", now)).toBe(false);
});
