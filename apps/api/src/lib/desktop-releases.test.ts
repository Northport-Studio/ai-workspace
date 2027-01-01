import { generateKeyPairSync } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp } from "../testing/harness.ts";
import { DESKTOP_INSTALLERS, OFFICIAL_DESKTOP_FEED, UpstreamDesktopFeed } from "./desktop-releases.ts";

// A stand-in for GitHub: the App's installation on a private repository, its releases, and signed asset links.
const assets = [...DESKTOP_INSTALLERS, "latest.json", "Yard_0.2.0_aarch64.app.tar.gz"].map((name, i) => ({ id: 100 + i, name }));
const releases = [
	{ tag_name: "desktop-v0.3.0", draft: true, prerelease: false, assets },
	{ tag_name: "v1.9.0", draft: false, prerelease: false, assets: [] },
	{ tag_name: "desktop-v0.2.0", draft: false, prerelease: false, assets },
];
const asked: string[] = [];
let gh: ReturnType<typeof Bun.serve>;
let t: TestApp;

beforeAll(async () => {
	gh = Bun.serve({
		port: 0,
		fetch(req) {
			const { pathname } = new URL(req.url);
			asked.push(`${req.method} ${pathname}`);
			if (pathname === "/repos/northport/atlas/installation") return Response.json({ id: 9 });
			if (pathname === "/app/installations/9/access_tokens") return Response.json({ token: "ghs_test", expires_at: new Date(Date.now() + 3_600_000).toISOString() });
			if (req.headers.get("authorization") !== "Bearer ghs_test" && pathname.startsWith("/repos/")) return new Response("no", { status: 401 });
			if (pathname === "/repos/northport/atlas/releases") return Response.json(releases);
			const tag = pathname.match(/^\/repos\/northport\/atlas\/releases\/tags\/(.+)$/)?.[1];
			if (tag) {
				const r = releases.find((x) => x.tag_name === tag);
				return r ? Response.json(r) : new Response("not found", { status: 404 });
			}
			const id = Number(pathname.match(/^\/repos\/northport\/atlas\/releases\/assets\/(\d+)$/)?.[1]);
			const asset = assets.find((a) => a.id === id);
			if (asset && req.headers.get("accept") === "application/octet-stream") return Response.redirect(`${gh.url}signed/${asset.name}?sig=x`, 302);
			if (pathname === "/signed/latest.json")
				return Response.json({ version: "0.2.0", platforms: { "darwin-aarch64": { signature: "s", url: "https://github.com/northport/atlas/releases/download/desktop-v0.2.0/Yard_0.2.0_aarch64.app.tar.gz" } } });
			return new Response("not found", { status: 404 });
		},
	});
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	t = await createTestApp({
		PUBLIC_API_URL: "https://api.example.com",
		DESKTOP_RELEASES_REPO: "northport/atlas",
		GITHUB_API_URL: gh.url.href.replace(/\/$/, ""),
		GITHUB_APP_ID: "1",
		GITHUB_APP_SLUG: "yard",
		GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
		GITHUB_APP_CLIENT_ID: "Iv1.x",
		GITHUB_APP_CLIENT_SECRET: "s",
	});
});
afterAll(async () => {
	await t.close();
	gh.stop(true);
});

describe("Yard for desktop served from a private repository's releases", () => {
	test("the Register runner dialog links to this API once a published release holds every installer", async () => {
		const body = (await (await t.request("/v1/runner/releases")).json()) as { desktop: Record<string, string> | null };
		expect(body.desktop).toEqual({
			macArm: "https://api.example.com/v1/desktop/latest/Yard-macos-arm64.dmg",
			macIntel: "https://api.example.com/v1/desktop/latest/Yard-macos-x64.dmg",
			windows: "https://api.example.com/v1/desktop/latest/Yard-windows-x64.exe",
			linux: "https://api.example.com/v1/desktop/latest/Yard-linux-x64.AppImage",
		});
	});

	test("an installer under latest redirects to the newest published release by its tag, never a draft", async () => {
		const res = await t.request("/v1/desktop/latest/Yard-windows-x64.exe", { redirect: "manual" });
		expect(res.status).toBe(302);
		expect(res.headers.get("location")).toBe("https://api.example.com/v1/desktop/releases/desktop-v0.2.0/Yard-windows-x64.exe");
		expect(res.headers.get("x-yard-version")).toBe("0.2.0");
		expect(res.headers.get("cache-control")).toBe("no-store");
		const versioned = await t.request("/v1/desktop/releases/desktop-v0.2.0/Yard-windows-x64.exe", { redirect: "manual" });
		expect(versioned.status).toBe(302);
		expect(versioned.headers.get("location")).toBe(`${gh.url}signed/Yard-windows-x64.exe?sig=x`);
	});

	test("the live version and its versioned installer links", async () => {
		const res = await t.request("/v1/desktop/latest");
		expect(res.status).toBe(200);
		const body = (await res.json()) as { version: string; tag: string; publishedAt: string | null; installers: { name: string; url: string }[] };
		expect(body.version).toBe("0.2.0");
		expect(body.tag).toBe("desktop-v0.2.0");
		// The stub's latest.json has no pub_date.
		expect(body.publishedAt).toBeNull();
		expect(body.installers.find((i) => i.name === "Yard-windows-x64.exe")?.url).toBe("https://api.example.com/v1/desktop/releases/desktop-v0.2.0/Yard-windows-x64.exe");
		expect(body.installers).toHaveLength(4);
	});

	test("latest.json points the updater at this API, and versioned files resolve by tag", async () => {
		const manifest = (await (await t.request("/v1/desktop/latest/latest.json")).json()) as { platforms: Record<string, { url: string }> };
		expect(manifest.platforms["darwin-aarch64"]!.url).toBe("https://api.example.com/v1/desktop/releases/desktop-v0.2.0/Yard_0.2.0_aarch64.app.tar.gz");
		const file = await t.request("/v1/desktop/releases/desktop-v0.2.0/Yard_0.2.0_aarch64.app.tar.gz", { redirect: "manual" });
		expect(file.status).toBe(302);
	});

	test("nothing else is served: unknown names, drafts, other tags, paths", async () => {
		for (const path of [
			"/v1/desktop/latest/secret.txt",
			"/v1/desktop/releases/desktop-v0.3.0/Yard-macos-x64.dmg",
			"/v1/desktop/releases/v1.9.0/Yard-macos-x64.dmg",
			"/v1/desktop/releases/desktop-v0.2.0/..%2F..%2Fsecret",
		]) {
			expect([path, (await t.request(path, { redirect: "manual" })).status]).toEqual([path, 404]);
		}
	});
});

describe("a self-hosted server without desktop builds passes the official manifest on", () => {
	const signed = { version: "0.80.0", platforms: { "darwin-aarch64": { url: "https://api.useyard.app/v1/desktop/releases/v0.80.0/Yard.app.tar.gz", signature: "c2ln" } } };
	const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

	test("the official server never asks itself", () => {
		expect(UpstreamDesktopFeed.isSelf("https://api.useyard.app")).toBe(true);
		expect(UpstreamDesktopFeed.isSelf("https://api.yard.example.com")).toBe(false);
	});

	test("a signed manifest is passed on unchanged and kept for 10 minutes", async () => {
		let asked = 0;
		let now = 0;
		const feed = new UpstreamDesktopFeed(OFFICIAL_DESKTOP_FEED, async (url) => (asked++, expect(url).toBe(OFFICIAL_DESKTOP_FEED), answer(signed)()), () => now);
		expect(await feed.manifest()).toEqual(signed);
		now = 9 * 60_000;
		await feed.manifest();
		expect(asked).toBe(1);
		now = 11 * 60_000;
		await feed.manifest();
		expect(asked).toBe(2);
	});

	test("an unsigned, non-https or failed answer is not passed on", async () => {
		const unsigned = { version: "0.80.0", platforms: { "darwin-aarch64": { url: "https://x/y.tar.gz", signature: "" } } };
		const plain = { version: "0.80.0", platforms: { "darwin-aarch64": { url: "http://x/y.tar.gz", signature: "c2ln" } } };
		for (const fetcher of [answer(unsigned), answer(plain), answer({ version: "0.80.0", platforms: {} }), answer(signed, 503), async () => Promise.reject(new Error("offline"))]) {
			expect(await new UpstreamDesktopFeed(OFFICIAL_DESKTOP_FEED, fetcher).manifest()).toBeNull();
		}
	});
});
