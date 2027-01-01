// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { isData, precacheList, strategyFor } from "./offline.ts";

const ORIGIN = "https://useyard.app";
const IMMUTABLE = new Set(["/_app/immutable/entry/start.abc.js", "/_app/immutable/assets/app.def.css"]);
const get = (url: string, mode?: string) => strategyFor({ url, method: "GET", mode }, ORIGIN, IMMUTABLE);

describe("the service worker keeps the static shell only (O54)", () => {
	test("caches no /v1/ URL, on this origin or the API's, as a page or a file", () => {
		for (const url of [`${ORIGIN}/v1/orgs`, `${ORIGIN}/v1/auth/me?x=1`, `${ORIGIN}/api/v1/items`, `${ORIGIN}/api/anything`, "https://api.useyard.app/v1/orgs", `${ORIGIN}/ws`, `${ORIGIN}/proxy/v1/x`]) {
			expect(get(url)).toBeNull();
			expect(get(url, "navigate")).toBeNull();
		}
		expect(precacheList(["/v1/x.png", "/v1/fonts/a.woff2", "/theme.js"]).some((p) => p.includes("/v1/"))).toBe(false);
		expect(isData("/v1")).toBe(true);
	});

	test("leaves writes, ranges, other origins and the site's files alone", () => {
		expect(strategyFor({ url: `${ORIGIN}/theme.js`, method: "POST" }, ORIGIN, IMMUTABLE)).toBeNull();
		expect(strategyFor({ url: `${ORIGIN}/theme.js`, method: "GET", range: true }, ORIGIN, IMMUTABLE)).toBeNull();
		expect(get("https://cdn.example.com/theme.js")).toBeNull();
		expect(get(`${ORIGIN}/marketing/board-dark.png`)).toBeNull();
		expect(get(`${ORIGIN}/_app/version.json`)).toBeNull();
		expect(get(`${ORIGIN}/view-frame.html`, "navigate")).toBeNull();
	});

	test("the build's files from the cache, the shell's files and pages from the network first", () => {
		expect(get(`${ORIGIN}/_app/immutable/entry/start.abc.js`)).toBe("immutable");
		expect(get(`${ORIGIN}/theme.js`)).toBe("asset");
		expect(get(`${ORIGIN}/icon-192.png`)).toBe("asset");
		expect(get(`${ORIGIN}/northport/all/items`, "navigate")).toBe("page");
		expect(precacheList(["/theme.js", "/og.png", "/fonts/vt323.woff2", "/sitemap.xml"])).toEqual(["/theme.js", "/fonts/vt323.woff2", "/200.html"]);
	});
});
