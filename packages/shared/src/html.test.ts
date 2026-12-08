import { expect, test } from "bun:test";
import { escapeHtml } from "./html.ts";

test("escapeHtml makes every markup character an entity, and leaves the rest", () => {
	expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
	expect(escapeHtml("&amp;")).toBe("&amp;amp;");
	expect(escapeHtml("plain text, ünïcode")).toBe("plain text, ünïcode");
});
