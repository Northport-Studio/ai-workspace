// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { canWake, wakeable, wakeMachine } from "./wake.ts";

describe("Wake", () => {
	test("shows only for an offline computer", () => {
		expect(wakeable({ online: false, kind: "computer" })).toBe(true);
		expect(wakeable({ online: true, kind: "computer" })).toBe(false);
		expect(wakeable({ online: false, kind: "box" })).toBe(false);
		expect(wakeable({ online: false, kind: "phone" })).toBe(false);
	});

	test("the org home's machines card shows it only to who may wake it", () => {
		expect(canWake({ online: false, kind: "computer", canManage: true })).toBe(true);
		expect(canWake({ online: false, kind: "computer", canManage: false })).toBe(false);
		expect(canWake({ online: false, kind: "computer" })).toBe(false);
		expect(canWake({ online: true, kind: "computer", canManage: true })).toBe(false);
	});

	test("toasts the API's words: which machine sent it, or why it could not", async () => {
		const shown: [string, string | undefined][] = [];
		const show = (text: string, tone?: "default" | "error") => void shown.push([text, tone]);
		const ok = await wakeMachine("m1", "org", { show, client: { wake: async () => ({ via: { id: "m2", name: "lee-mbp" }, message: "Sent a wake signal through lee-mbp." }) } });
		const refused = await wakeMachine("m1", "org", { show, client: { wake: async () => Promise.reject(new Error("No other machine of yours is online on its network.")) } });
		expect([ok, refused]).toEqual([true, false]);
		expect(shown).toEqual([
			["Sent a wake signal through lee-mbp.", undefined],
			["No other machine of yours is online on its network.", "error"],
		]);
	});
});
