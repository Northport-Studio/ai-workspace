// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { API_URL } from "#lib/env.ts";
import { LocalImages } from "./local-image.svelte.ts";

const file = (path: string) => `${API_URL}/v1/workspaces/ws_abc123/file?path=${encodeURIComponent(path)}`;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("LocalImages", () => {
	test("outside Yard for desktop, and for other addresses, the address is used as it is", () => {
		let asked = 0;
		const off = new LocalImages(async () => (asked++, null), () => false);
		expect(off.src(file("a.png"))).toBe(file("a.png"));
		const on = new LocalImages(async () => (asked++, null), () => true);
		expect(on.src("https://cdn.example/a.png")).toBe("https://cdn.example/a.png");
		expect(on.src(undefined)).toBeUndefined();
		expect(asked).toBe(0);
	});

	test("in the window: nothing while the listener is asked, then the blob URL; once per address", async () => {
		const asked: string[] = [];
		const images = new LocalImages(async (url) => (asked.push(url), new Blob(["png"])), () => true, () => "blob:local/1");
		expect(images.src(file("a.png"))).toBeUndefined();
		expect(images.src(file("a.png"))).toBeUndefined();
		await settle();
		await settle();
		expect(images.src(file("a.png"))).toBe("blob:local/1");
		expect(asked).toEqual([file("a.png")]);
	});

	test("the listener did not answer with the picture: the API's address", async () => {
		const images = new LocalImages(async () => null, () => true);
		images.src(file("b.png"));
		await settle();
		await settle();
		expect(images.src(file("b.png"))).toBe(file("b.png"));
		const failing = new LocalImages(async () => Promise.reject(new Error("refused")), () => true);
		failing.src(file("c.png"));
		await settle();
		await settle();
		expect(failing.src(file("c.png"))).toBe(file("c.png"));
	});
});
