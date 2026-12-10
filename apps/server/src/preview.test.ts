import { describe, expect, test } from "bun:test";
import { frameableBy, parsePreview } from "./preview.ts";

describe("link previews", () => {
	test("open-graph tags win, in either attribute order, with entities decoded and the image made absolute", () => {
		const html = `<html><head><title>Fallback</title>
			<meta property="og:title" content="Bulk select &amp; undo">
			<meta content='How the grid selects &quot;many&quot;' name="description">
			<meta property="og:image" content="/img/card.png"><meta property="og:site_name" content="Northport"></head></html>`;
		expect(parsePreview(html, "https://docs.northport.dev/guides/select")).toEqual({
			url: "https://docs.northport.dev/guides/select",
			title: "Bulk select & undo",
			description: 'How the grid selects "many"',
			image: "https://docs.northport.dev/img/card.png",
			site: "Northport",
			frameable: true,
		});
	});

	test("a bare page falls back to its title and host; hostile image targets are dropped", () => {
		expect(parsePreview("<title> Plain\n page </title>", "https://example.com/a")).toMatchObject({ title: "Plain page", description: null, image: null, site: "example.com" });
		expect(parsePreview('<meta property="og:image" content="javascript:alert(1)">', "https://example.com/").image).toBeNull();
		expect(parsePreview('<meta property="og:image" content="data:image/png;base64,AAAA">', "https://example.com/").image).toBeNull();
		expect(parsePreview("", "https://example.com/")).toMatchObject({ title: null, site: "example.com" });
	});

	test("framing: frame-ancestors wins over X-Frame-Options, every policy counts, named hosts are a refusal", () => {
		const none = { xfo: [], csp: [] };
		expect(frameableBy(none)).toBe(true);
		expect(frameableBy({ ...none, xfo: ["DENY"] })).toBe(false);
		expect(frameableBy({ ...none, xfo: ["sameorigin"] })).toBe(false);
		expect(frameableBy({ ...none, xfo: ["ALLOW-FROM https://a.example"] })).toBe(true);
		expect(frameableBy({ ...none, csp: ["default-src 'self'; frame-ancestors 'none'"] })).toBe(false);
		expect(frameableBy({ ...none, csp: ["frame-ancestors 'self' https://partner.example"] })).toBe(false);
		expect(frameableBy({ xfo: ["DENY"], csp: ["frame-ancestors *"] })).toBe(true);
		expect(frameableBy({ ...none, csp: ["frame-ancestors https:"] })).toBe(true);
		expect(frameableBy({ ...none, csp: ["frame-ancestors *", "frame-ancestors 'self'"] })).toBe(false);
		expect(frameableBy({ ...none, csp: ["script-src 'self'"] })).toBe(true);
	});
});
