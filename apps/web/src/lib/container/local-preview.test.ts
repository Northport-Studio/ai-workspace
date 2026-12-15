// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import { localPreviewAddress, localPreviewOrigin, localPreviewSignIn } from "./previews.svelte.ts";

const PROJECT = "ctr_01jabcdefghjkmnpqrstvwxyz0";

describe("local previews", () => {
	test("each port of each project is a host of its own on the listener", () => {
		expect(localPreviewOrigin("http://127.0.0.1:41234", PROJECT, 5173)).toBe("http://5173-01jabcdefghjkmnpqrstvwxyz0.localhost:41234");
	});

	test("the sign-in carries the ticket once and a path on the same host", () => {
		const origin = "http://3000-x.localhost:1";
		expect(localPreviewSignIn(origin, "a.b", "/app?x=1")).toBe(`${origin}/__yard/auth?ticket=a.b&next=%2Fapp%3Fx%3D1`);
		expect(localPreviewSignIn(origin, "a.b", "//evil.test")).toBe(`${origin}/__yard/auth?ticket=a.b&next=%2F`);
	});

	test("asks for a preview ticket, and is null (the relay) without one", async () => {
		const asked: unknown[] = [];
		const local = await localPreviewAddress("wsp_1", PROJECT, 3000, "/", async (ws, body) => {
			asked.push([ws, body]);
			return { url: "http://127.0.0.1:41234", ticket: "t.s" };
		});
		expect(asked).toEqual([["wsp_1", { purpose: "preview", project: PROJECT, port: 3000 }]]);
		expect(local).toEqual({ src: "http://3000-01jabcdefghjkmnpqrstvwxyz0.localhost:41234/__yard/auth?ticket=t.s&next=%2F", url: "http://3000-01jabcdefghjkmnpqrstvwxyz0.localhost:41234/" });
		expect(await localPreviewAddress("wsp_1", PROJECT, 3000, "/", async () => null)).toBeNull();
	});
});
