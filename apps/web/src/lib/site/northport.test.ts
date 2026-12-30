// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { templateBody, templateTitle } from "./northport.ts";

const page = `<!DOCTYPE html><html><head><title> Northport </title><script type="module" src="site.js"></script></head>
<body class="p-site np-site"><svg><use href="pane/assets/icons/icons.svg#i-mail"/></svg><img src="pane/assets/logo/yard-mark.svg"><script>x()</script></body></html>`;

describe("the Northport template preview", () => {
	test("takes the body without scripts and points Pane's files at the app's", () => {
		const body = templateBody(page, { sprite: "/s.svg", yardMark: "/m.svg" });
		expect(body).toContain('href="/s.svg#i-mail"');
		expect(body).toContain('src="/m.svg"');
		expect(body).not.toContain("<script");
	});
	test("reads the title", () => expect(templateTitle(page)).toBe("Northport"));
});
