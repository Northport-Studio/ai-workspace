/**
 * The meta of the public pages (Seo.svelte draws it): the canonical address, the JSON-LD, and each marketing page's
 * title and description in one place, so a test can hold them to what search engines show.
 */
import { SITE } from "./content.ts";

export interface PageMeta {
	title: string;
	description: string;
	path: string;
}

export const PAGES = {
	home: { title: SITE.title, description: SITE.description, path: "/" },
	pricing: { title: "Pricing: free on your own machine, pay when you share it", description: "Yard is free for solo work. Studio and Agency add a shared org, remote boxes and client projects. Prices in euros, without VAT.", path: "/pricing" },
	download: { title: "Download Yard for macOS, Windows and Linux", description: "Yard for desktop runs your projects and agents on your own computer. Free, signed installers for macOS, Windows and Linux.", path: "/download" },
} satisfies Record<string, PageMeta>;

export function canonicalUrl(path: string): string {
	return `${SITE.url}${path === "/" ? "/" : path}`;
}

/** schema.org objects as `<script type="application/ld+json">`; `<` is escaped so the data can never close the element. */
export function jsonLdHtml(schema: Record<string, unknown>[]): string {
	return schema.map((item) => `<script type="application/ld+json">${JSON.stringify(item).replace(/</g, "\\u003c")}</` + "script>").join("");
}
