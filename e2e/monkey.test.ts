import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { EDGE_IMAGES, EDGE_LIMITS, EDGE_LENGTH, EDGE_MARKUP, EDGE_SCRIPTS } from "../packages/shared/src/testing/edge-cases.ts";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, TOP } from "./helpers.ts";

/**
 * Monkey test: the monkey workspace (`seedMonkey`: every case of `packages/shared/src/testing/edge-cases.ts` as titles,
 * notes, links, uploads, projects, a spec, a chat and comments) at a desktop and a phone size. No page scrolls sideways,
 * nothing logs an error, markup-looking text stays text, odd pictures dropped on the canvas show or say they cannot,
 * and the contract's limits hold at the edge and refuse one past it with a 400.
 */
let e2e: E2E;
const T = { timeout: 20_000 };
const VIEWPORTS = [
	{ id: "desktop", width: 1440, height: 900 },
	{ id: "phone", width: 390, height: 844 },
] as const;
const FIXTURES = join(import.meta.dir, "fixtures", "monkey");
const CANVAS_READY = "[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]";

const monkey = () => e2e.seeded.monkey!;
const base = () => `/${e2e.seeded.org.slug}/w/${monkey().workspace.slug}`;

/** What must hold on any page: no sideways scroll, nothing made from markup-looking text, no script from an SVG. */
async function sane(page: Page, where: string): Promise<void> {
	const state = await page.evaluate(() => ({
		overflow: document.documentElement.scrollWidth - window.innerWidth,
		injected: document.querySelectorAll("img[src='x']").length,
		xss: (window as unknown as { __monkeyXss?: unknown }).__monkeyXss ?? null,
		svg: (window as unknown as { __svgScriptRan?: unknown }).__svgScriptRan ?? null,
		title: document.title,
		// A list row whose text runs out of it: a long word that neither wraps nor is cut.
		spills: [...document.querySelectorAll("li")]
			.filter((li) => li.closest("[data-canvas-layer]") === null && getComputedStyle(li).overflowX === "visible" && li.scrollWidth > li.clientWidth + 2)
			.map((li) => (li.textContent ?? "").trim().slice(0, 40)),
	}));
	expect({ where, ...state }).toEqual({ where, overflow: 0, injected: 0, xss: null, svg: null, title: expect.not.stringContaining("svg-script-ran"), spills: [] });
}

/** Console errors and uncaught exceptions since `mark`. */
const errorsSince = (mark: number) => e2e.errors.slice(mark);

async function openCanvas(page: Page, width: number): Promise<void> {
	await page.goto(`${e2e.baseUrl}${base()}/canvases/main`, { waitUntil: "domcontentloaded" });
	await page.waitForSelector(CANVAS_READY, { state: "attached", ...T });
	// Under 900px a tab opens as a list: the canvas is one press away.
	if (width < 900) await page.locator("[data-view-row] [data-board-view='canvas']").click();
	await page.waitForSelector(`[data-view='canvas'][data-board-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]`, T);
}

beforeAll(async () => {
	e2e = await startE2E({ monkey: true });
}, 300_000);
afterAll(() => e2e?.stop());

describe("monkey", () => {
	for (const vp of VIEWPORTS) {
		test(
			`${vp.id}: the canvas, Home, Projects, Files and every project of the monkey workspace hold their width and log no error`,
			async () => {
				const page = await (await e2e.context("alex", vp)).newPage();
				await journey(`monkey-pages-${vp.id}`, () => [page], async () => {
					const mark = e2e.errors.length;
					await openCanvas(page, vp.width);
					await sane(page, "canvas");
					for (const [where, path, ready] of [
						["home", `${base()}?home`, "[data-view='home']"],
						["projects", `${base()}/projects`, "[data-view='projects'] [data-projects-list]"],
						["files", `${base()}/files`, "[data-view='files']"],
					] as const) {
						await page.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
						await page.locator(ready).first().waitFor(T);
						await page.waitForTimeout(500);
						await sane(page, where);
					}
					// Every project opens, those whose titles slug to nothing (CJK, emoji) too.
					for (const [key, project] of Object.entries(monkey().projects)) {
						await page.goto(`${e2e.baseUrl}${base()}/c/${project.slug}`, { waitUntil: "domcontentloaded" });
						await page.locator("[data-view='container']").first().waitFor(T);
						// The Plan tab's criteria and steps are below the fold: scrolled to, they draw.
						await page.locator("[data-project-progress]").first().scrollIntoViewIfNeeded().catch(() => {});
						await page.waitForTimeout(300);
						await sane(page, `project ${key} (${project.slug})`);
					}
					expect(errorsSince(mark)).toEqual([]);
				})();
				await page.context().close();
			},
			240_000,
		);
	}

	test(
		"a comment thread of an 8000-character comment, long words, markup and right-to-left replies opens beside its note and holds its width",
		async () => {
			const page = await (await e2e.context("alex", VIEWPORTS[0])).newPage();
			await journey("monkey-comments", () => [page], async () => {
				const mark = e2e.errors.length;
				await openCanvas(page, VIEWPORTS[0].width);
				const badge = page.locator(`${TOP}[data-bid="${monkey().blocks["body:long-word"]}"] [data-comment-badge]`).first();
				await badge.click();
				const thread = page.locator("[data-comment-thread]").first();
				await thread.waitFor(T);
				await page.waitForTimeout(500);
				await sane(page, "comment thread");
				// The thread's own column: nothing in it is wider than it.
				const wider = await thread.evaluate((el) => {
					const r = el.getBoundingClientRect();
					return [...el.querySelectorAll("*")].filter((c) => c.getBoundingClientRect().right > r.right + 2).map((c) => (c.textContent ?? "").trim().slice(0, 40)).slice(0, 5);
				});
				expect(wider).toEqual([]);
				expect(errorsSince(mark)).toEqual([]);
			})();
			await page.context().close();
		},
		120_000,
	);

	test(
		"a project title at its max is cut with an ellipsis in the sidebar, the Projects list and the project's header, and its full text shows on hover",
		async () => {
			const page = await (await e2e.context("alex", VIEWPORTS[0])).newPage();
			await journey("monkey-long-title", () => [page], async () => {
				const title = EDGE_LENGTH.find((c) => c.id === "project-title-max")!.value;
				for (const [path, ready] of [
					[`${base()}/projects`, "[data-view='projects'] [data-projects-list]"],
					[`${base()}/c/${monkey().projects["project-title-max"]!.slug}`, "[data-view='container'] [data-project-title]"],
				] as const) {
				await page.goto(`${e2e.baseUrl}${path}`, { waitUntil: "domcontentloaded" });
				await page.locator(ready).first().waitFor(T);
				await page.waitForTimeout(300);
				const cut = await page.evaluate((title) => {
					// The tab strip has a card of its own on hover instead of a browser tip: checked below.
					const hits = [...document.querySelectorAll("body *")].filter((el) => el.children.length === 0 && el.textContent?.trim() === title.trim() && !el.closest("[data-tab-strip]"));
					return hits.map((el) => {
						const s = getComputedStyle(el);
						const box = el as HTMLElement;
						// Hover shows it: a `title` on it or around it holds the whole text.
						let tip = "";
						for (let a: Element | null = el; a && !tip; a = a.parentElement) tip = a.getAttribute("title") ?? "";
						const where = el.closest("[data-sidebar], [data-view]")?.getAttribute("data-sidebar") ? "sidebar" : (el.closest("[data-view]")?.getAttribute("data-view") ?? "?");
						return { where, html: el.parentElement!.outerHTML.slice(0, 160), overflowing: box.scrollWidth > box.clientWidth, ellipsis: s.textOverflow === "ellipsis", hidden: s.overflow === "hidden" || s.overflowX === "hidden", tip: tip.trim() === title.trim() };
					});
				}, title);
				// The full title is in the page (the sidebar row and the list row), and wherever it does not fit it is cut with an ellipsis.
				expect(cut.length).toBeGreaterThan(0);
				for (const row of cut.filter((r) => r.overflowing)) expect(row).toMatchObject({ where: row.where, ellipsis: true, hidden: true, tip: true });
				}
				// The project's tab, cut in the strip: its card on hover has the whole title.
				await page.locator("[data-tab-strip] [data-tab^='project:']").first().hover();
				const card = page.locator("[data-tab-card]");
				await card.waitFor(T);
				expect((await card.locator("[data-tab-card-title]").innerText()).trim()).toBe(EDGE_LENGTH.find((c) => c.id === "project-title-max")!.value.trim());
			})();
			await page.context().close();
		},
		120_000,
	);

	test(
		"right-to-left, stacked-mark and one-character titles keep their row's layout: the state word stays where it is in every row, and nothing overlaps it",
		async () => {
			const page = await (await e2e.context("alex", VIEWPORTS[0])).newPage();
			await journey("monkey-rows", () => [page], async () => {
				// The sidebar open, as this browser would keep it.
				await page.addInitScript(() => localStorage.setItem("yard:frame", JSON.stringify({ sidebarOpen: true })));
				await page.goto(`${e2e.baseUrl}${base()}/projects`, { waitUntil: "domcontentloaded" });
				await page.locator("[data-sidebar='left'] :text-is('draft')").first().waitFor(T);
				// The sidebar's project rows: a title and, at the end, the state word ("draft").
				const rows = await page.locator("[data-sidebar='left']").first().evaluate((bar) =>
					[...bar.querySelectorAll("*")]
						.filter((el) => el.children.length === 0 && el.textContent?.trim() === "draft")
						.map((note) => {
							const row = note.closest("a, button, li")!;
							const title = [...row.querySelectorAll("*")].filter((el) => el !== note && el.children.length === 0 && (el.textContent ?? "").trim()).sort((a, b) => (b.textContent ?? "").length - (a.textContent ?? "").length)[0]!;
							const [t, n] = [title.getBoundingClientRect(), note.getBoundingClientRect()];
							return { title: (title.textContent ?? "").trim().slice(0, 30), titleRight: Math.round(t.right), noteLeft: Math.round(n.left), noteRight: Math.round(n.right) };
						}),
				);
				expect(rows.length).toBeGreaterThan(4);
				// Every state word ends at the same place, and no title reaches into it.
				const right = rows[0]!.noteRight;
				for (const row of rows) expect(row).toMatchObject({ title: row.title, noteRight: right });
				for (const row of rows) expect({ title: row.title, overlaps: row.titleRight > row.noteLeft + 1 }).toEqual({ title: row.title, overlaps: false });
			})();
			await page.context().close();
		},
		120_000,
	);

	test(
		"on a phone, the project titled with one character is a row at least 44px tall that opens the project",
		async () => {
			const page = await (await e2e.context("alex", VIEWPORTS[1])).newPage();
			await journey("monkey-one-char-phone", () => [page], async () => {
				const slug = monkey().projects["one-char"]!.slug;
				await page.goto(`${e2e.baseUrl}${base()}/projects`, { waitUntil: "domcontentloaded" });
				const row = page.locator(`[data-view='projects'] [data-container-row='${slug}']`).first();
				await page.locator("[data-view='projects'] [data-projects-list] [role='option']").first().waitFor(T);
				// Older drafts fold under "Show N more drafts".
				const more = page.locator("[data-view='projects'] button", { hasText: /^Show \d+ more/ });
				for (let i = 0; i < 3 && !(await row.isVisible()) && (await more.count()); i++) await more.first().click();
				await row.waitFor(T);
				const box = (await row.boundingBox())!;
				expect(box.height).toBeGreaterThanOrEqual(44);
				await row.getByText("a", { exact: true }).first().click();
				await page.waitForURL((url) => url.pathname.endsWith(`/c/${slug}`), T);
			})();
			await page.context().close();
		},
		120_000,
	);

	test(
		"odd pictures dropped on the canvas: the ones a browser can draw show inside their block, the others say they cannot be shown",
		async () => {
			const vp = VIEWPORTS[0];
			const page = await (await e2e.context("alex", vp)).newPage();
			await journey("monkey-drops", () => [page], async () => {
				const mark = e2e.errors.length;
				await openCanvas(page, vp.width);
				const types: Record<string, string> = { png: "image/png", gif: "image/gif", jpg: "image/jpeg", svg: "image/svg+xml", heic: "image/heic" };
				const drops = [...EDGE_IMAGES.map((img) => ({ name: img.file, file: img.file, renders: img.renders })), { name: "🎉🎉.png", file: "one-pixel.png", renders: true }];
				for (const drop of drops) {
					const before = new Set(await page.locator(TOP).evaluateAll((els) => els.map((el) => el.getAttribute("data-bid"))));
					const bytes = [...readFileSync(join(FIXTURES, drop.file))];
					await page.locator("[data-view='canvas'] [data-canvas]").first().evaluate(
						(node, { name, bytes, type }) => {
							const dt = new DataTransfer();
							dt.items.add(new File([new Uint8Array(bytes)], name, { type }));
							const rect = node.getBoundingClientRect();
							const at = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
							for (const t of ["dragenter", "dragover", "drop"]) node.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true, ...at }));
						},
						{ name: drop.name, bytes, type: types[drop.file.split(".").pop()!]! },
					);
					const id = await until(
						`the block of ${drop.name}`,
						() => page.locator(TOP).evaluateAll((els, seen) => els.map((el) => el.getAttribute("data-bid")).find((b) => b && !seen.includes(b)) ?? null, [...before]),
						(found) => !!found,
						20_000,
					);
					const block = page.locator(`${TOP}[data-bid="${id}"]`);
					if (drop.renders) {
						const img = block.locator("img").first();
						await until(`${drop.name} drawn`, () => img.evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).catch(() => false), Boolean, 20_000);
						const [b, i] = [await block.boundingBox(), await img.boundingBox()];
						expect(i!.x >= b!.x - 1 && i!.y >= b!.y - 1 && i!.x + i!.width <= b!.x + b!.width + 1 && i!.y + i!.height <= b!.y + b!.height + 1).toBe(true);
						if (/panorama|tower|no-size/.test(drop.file)) {
							// Opened large, it stays inside the pane (which scrolls), and the page does not scroll sideways.
							await block.dblclick();
							const pane = page.locator("[data-expand-pane]").first();
							await pane.locator("img").first().waitFor(T);
							await sane(page, `${drop.name} opened large`);
							await page.keyboard.press("Escape");
							await pane.waitFor({ state: "detached", ...T });
						}
					} else {
						await block.locator("[data-image-broken]").waitFor(T);
						expect(await block.locator("img").count()).toBe(0);
						// Opened large, it says the same, with the file's name.
						await block.dblclick();
						const pane = page.locator("[data-expand-pane]").first();
						await pane.locator("[data-image-broken]").waitFor(T);
						expect(await pane.locator("[data-image-broken]").innerText()).toContain(drop.name);
						await page.keyboard.press("Escape");
						await pane.waitFor({ state: "detached", ...T });
					}
					await sane(page, `after dropping ${drop.name}`);
				}
				expect(errorsSince(mark)).toEqual([]);
			})();
			await page.context().close();
		},
		240_000,
	);

	test("an upload downloads under its own name, and an SVG is never served as a document that could run its script", async () => {
		const { workspace, files } = monkey();
		const head = async (path: string, download: boolean) => {
			const res = await fetch(`${e2e.apiUrl}/v1/workspaces/${workspace.id}/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`, { headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex } });
			await res.arrayBuffer();
			return { status: res.status, type: res.headers.get("content-type"), disposition: res.headers.get("content-disposition") ?? "", csp: res.headers.get("content-security-policy") ?? "" };
		};
		// 🎉🎉.png was stored as `<id>-file.png`: it is a picture, and saves as file.png.
		expect(files["file:emoji-stem"]).toMatch(/^uploads\/[0-9a-z]{8}-file\.png$/);
		expect((await head(files["file:emoji-stem"]!, false)).type).toBe("image/png");
		expect((await head(files["file:emoji-stem"]!, true)).disposition).toContain(`filename="file.png"`);
		expect((await head(files["file:spaces"]!, true)).disposition).toContain(`filename="name-with-spaces.PNG"`);
		expect((await head(files["file:cjk"]!, true)).disposition).toContain(`filename*=UTF-8''${encodeURIComponent("日本語.png")}`);
		// The SVG with a script: a download under a sandbox, even when not asked to download.
		const svg = await head(files["image:scripted-svg"]!, false);
		expect(svg.disposition).toStartWith("attachment");
		expect(svg.csp).toContain("sandbox");
		expect(svg.type).toBe("image/svg+xml");
	});

	test("text at each contract limit saves and reads back unchanged; one past it is refused with a 400, not a 500", async () => {
		const { workspace, projects } = monkey();
		const raw = (path: string, method: string, json: unknown) =>
			fetch(`${e2e.apiUrl}${path}`, { method, headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" }, body: JSON.stringify(json) });
		// The contract counts code points (zod's `max`), not UTF-16 units: an emoji is one.
		const text = (n: number) => [...`${"Ünïcödé 👩‍👩‍👧‍👦 ".repeat(n)}`].slice(0, n).join("");
		const padTo = (s: string, n: number) => s + "x".repeat(n - [...s].length);
		const cases = [
			{ what: "project title", path: `/v1/containers/${projects["same-title-2"]!.id}`, method: "PATCH", body: (v: string) => ({ title: v }), max: EDGE_LIMITS.projectTitle, read: async () => (await e2e.api<{ title: string }>("alex", `/v1/containers/${projects["same-title-2"]!.id}`)).title },
			{ what: "workspace name", path: `/v1/workspaces/${workspace.id}`, method: "PATCH", body: (v: string) => ({ name: v }), max: EDGE_LIMITS.workspaceName, read: async () => (await e2e.api<{ name: string }>("alex", `/v1/workspaces/${workspace.id}`)).name },
			{ what: "person's name", path: "/v1/auth/me", method: "PATCH", body: (v: string) => ({ name: v }), max: EDGE_LIMITS.personName, read: async () => (await e2e.api<{ user: { name: string } }>("alex", "/v1/auth/me")).user.name },
		];
		for (const c of cases) {
			const value = padTo(text(c.max).trimEnd(), c.max);
			const ok = await raw(c.path, c.method, c.body(value));
			expect({ what: c.what, status: ok.status }).toEqual({ what: c.what, status: 200 });
			expect(await c.read()).toBe(value);
			const over = await raw(c.path, c.method, c.body(`${value}x`));
			expect({ what: c.what, status: over.status }).toEqual({ what: c.what, status: 400 });
			expect(((await over.json()) as { error: string }).error).toMatch(/too big|at most|<=/i);
		}
		// A comment at 8000 characters, then 8001.
		const blockId = monkey().blocks["body:long-word"]!;
		const comment = padTo(text(EDGE_LIMITS.comment).trimEnd(), EDGE_LIMITS.comment);
		const thread = (await (await raw(`/v1/workspaces/${workspace.id}/comments`, "POST", { anchor: { kind: "block", blockId }, body: comment })).json()) as { id: string; comments: { body: string }[] };
		expect(thread.comments[0]!.body).toBe(comment);
		expect((await raw(`/v1/comment-threads/${thread.id}/comments`, "POST", { body: `${comment}x` })).status).toBe(400);
		// Markup-looking and right-to-left text is kept as it was typed.
		for (const c of [...EDGE_MARKUP, ...EDGE_SCRIPTS]) {
			const said = (await (await raw(`/v1/comment-threads/${thread.id}/comments`, "POST", { body: c.value })).json()) as { comments: { body: string }[] };
			expect(said.comments.at(-1)!.body).toBe(c.value.trim());
		}
	});
});
