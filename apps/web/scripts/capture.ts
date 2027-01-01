/**
 * Full-page screenshots of capture targets at desktop and mobile sizes.
 *
 *   bun apps/web/scripts/capture.ts --all
 *   bun apps/web/scripts/capture.ts --target design-system [--base-url http://localhost:5173]
 *
 * `--split` also writes one image per `[data-component]` element, which is
 * how individual components on /design-system are reviewed.
 *
 * Without --base-url it serves the production build (`bun run build:web`
 * first). Output goes to test-results/screenshots/<runId>/ (not tracked) with a manifest.
 * Fails on console errors or horizontal overflow, so a plausible-looking
 * screenshot of a broken page cannot slip through. It also fails when a bar
 * that must not scroll (the top bar, a toolbar, the footer, a header: marked
 * `data-no-clip`) is wider inside than it is, and, on the mobile viewport, on a
 * control under 44×44px in the parts of the frame a thumb uses on a phone
 * (marked `data-tap-region`: the top bar and its Menu, the footer, the projects
 * drawer, the sheets), inline links in running text aside.
 *
 * `--stack` also boots the API in-process on a free port (in-memory
 * Postgres), points the served build at it, seeds the demo org and captures
 * the targets that need a signed-in session.
 *
 * `--audit` also runs axe on every shot (WCAG 2.2 A and AA) and checks the design rules a page can show (one
 * accent-filled button, primaries 44px tall on a phone, no arrows or capitals in labels), and fails on any finding;
 * each target is captured in both themes, so both are audited. Every run fails on text below Pane's minimum (the
 * smallest step of its type scale, `--text-xs`: 11px, 12px at the comfortable scale). A page taller than Chromium can
 * draw at once is shot down to `MAX_SHOT_PX`.
 *
 * A target with `pane` is captured as a split pane of that size shows it, instead of at the two viewports: its steps
 * run in the desktop window, then the page they reached is drawn alone, as a pane's frame draws it, in a window the
 * pane's size (`<target>.pane.<theme>.png`; `--viewport pane` takes only these).
 *
 * Set CHROMIUM_PATH to use a system Chromium instead of Playwright's download.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import { CAPTURE_TARGETS, THEMES, VIEWPORTS } from "../src/lib/catalog/targets.ts";
import { seedAdmin, seedStudio, type Seeded } from "./seed.ts";
import { servePreviewFixture } from "./preview-fixture.ts";
import { serveBuild } from "./serve.ts";
import { bootDemoStack, type DemoStack } from "./stack.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
	const i = args.indexOf(`--${name}`);
	return i > -1 ? args[i + 1] : undefined;
};

const root = join(import.meta.dir, "..", "..", "..");
const runId = opt("run") ?? new Date().toISOString().replace(/[:.]/g, "-");
const outDir = opt("out") ?? join(root, "test-results", "screenshots", runId);
/** One target id, or several separated by commas. */
const only = opt("target");
const wanted = only ? new Set(only.split(",")) : null;
const viewportFilter = opt("viewport");
/**
 * `--narrow [width]`: the desktop shots are taken at 768 × 1024 instead (or at that width), a narrow window or a
 * tablet (the sidebar folds into the rail, the chat lies over the page). A target's own `narrow` does it for that one.
 */
const narrow = args.includes("--narrow") ? Number(opt("narrow")) || 768 : 0;
/** `light` or `dark`; both without it. */
const themeFilter = opt("theme");
const audit = args.includes("--audit");
/** The WCAG 2.2 A and AA rules. */
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];
/** `--marketing`: only the marketing page's screenshots, written to apps/web/static/marketing/ (needs the stack). */
const marketing = args.includes("--marketing");
const withStack = args.includes("--stack") || marketing;
const targets = CAPTURE_TARGETS.filter((t) => (marketing ? !!t.marketing : !t.marketing) && (withStack || !t.needsStack) && (marketing || args.includes("--all") || !wanted || wanted.has(t.id)));
if (only && targets.length === 0) {
	console.error(`unknown target "${only}". Known: ${CAPTURE_TARGETS.map((t) => t.id).join(", ")}`);
	process.exit(1);
}

const webConfig: { apiUrl?: string } = {};
let baseUrl = opt("base-url");
let server: ReturnType<typeof serveBuild> | undefined;
if (!baseUrl) {
	server = serveBuild(join(import.meta.dir, "..", "build"), 0, webConfig);
	baseUrl = `http://localhost:${server.port}`;
}

let seeded: Seeded | undefined;
let stack: DemoStack | undefined;
if (withStack) {
	stack = await bootDemoStack({ webUrl: baseUrl, apiPort: Number(opt("api-port") ?? 0) || undefined });
	// The served build reads the API origin from /config.js.
	webConfig.apiUrl = stack.apiUrl;
	seeded = stack.seeded;
	// The Studio's shots need its content; the browser tests' stack goes without it.
	await seedStudio(seeded, baseUrl!);
	// The admin sections need an instance admin; the claim screen needs there to be none.
	if (targets.some((t) => t.path.startsWith("/admin") && t.id !== "admin-claim")) await seedAdmin(seeded, baseUrl!);
}
/** The seeded project's key, for `:project` in a target's path (`/:org/:project/items`): the new shell's scope. */
const projectKey = seeded?.workspace
	? await fetch(`${stack!.apiUrl}/v1/projects/${seeded.workspace.id}/home`, { headers: { cookie: seeded.cookies.alex, origin: new URL(baseUrl!).origin } })
			.then((r) => r.json() as Promise<{ project?: { key?: string | null } }>)
			.then((home) => home.project?.key ?? "")
			.catch(() => "")
	: "";

/** Reads the stack's API as a seeded person (Alex unless `as`). */
const call = async <T>(path: string, init: { json?: unknown; as?: "alex" | "hannah" } = {}): Promise<T> => {
	const res = await fetch(`${stack!.apiUrl}${path}`, {
		method: init.json === undefined ? "GET" : "POST",
		headers: { cookie: seeded!.cookies[init.as ?? "alex"], origin: new URL(baseUrl!).origin, ...(init.json === undefined ? {} : { "content-type": "application/json" }) },
		body: init.json === undefined ? undefined : JSON.stringify(init.json),
	});
	if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
	return (await res.json()) as T;
};
const wants = (token: string) => targets.some((t) => t.path.includes(token));

/** The seeded container's item (`KEY-n`), for `:item` in a target's path: the item page and the split detail. */
const itemKey =
	seeded?.workspace && wants(":item")
		? await call<{ items: { key: string; title: string }[] }>(`/v1/projects/${seeded.workspace.id}/items`)
				.then(({ items }) => (items.find((i) => i.title.startsWith("Bulk select")) ?? items[0])?.key ?? "")
				.catch(() => "")
		: "";

/**
 * A project channel with a thread, for `:conversation` and `:thread` (the seed has no chat): Hannah asks, Alex
 * answers in the thread. Made once per run, as the API makes any channel.
 */
const chat =
	seeded?.workspace && wants(":conversation")
		? await (async () => {
				const hannah = await call<{ user: { id: string } }>("/v1/auth/me", { as: "hannah" }).then((me) => [me.user.id]).catch(() => []);
				const conversation = await call<{ id: string }>(`/v1/workspaces/${seeded!.workspace!.id}/conversations`, { json: { kind: "channel", name: "design-review", members: hannah } }).catch(() => call<{ id: string }>(`/v1/workspaces/${seeded!.workspace!.id}/conversations`, { json: { kind: "channel", name: "design-review", members: [] } }));
				// Hannah may not be in the channel: then Alex says it.
				const post = (body: string, as: "alex" | "hannah", threadRootId?: string) => {
					const json = { body, attachments: [], alsoInChannel: false, ...(threadRootId ? { threadRootId } : {}) };
					return call<{ id: string }>(`/v1/conversations/${conversation.id}/messages`, { as, json }).catch(() => call<{ id: string }>(`/v1/conversations/${conversation.id}/messages`, { json }));
				};
				await post("Morning! The asset grid ships behind a flag today.", "alex");
				const root = await post("Can someone look at the bulk bar before it goes out? The Undo toast lies over the last row on small screens.", "hannah");
				await post("Looking now. Moving the toast above the bar fixes it; I'll push it to the item.", "alex", root.id);
				await post("Thanks. Ping me when it's on the preview and I'll check it on my phone.", "hannah", root.id);
				await post("On the preview now.", "alex", root.id);
				await post("Reminder: design review is at 3.", "alex");
				return { conversation: conversation.id, thread: root.id };
			})().catch((err: unknown) => {
				console.error(`chat seed failed: ${String(err)}`);
				return null;
			})
		: null;

/** A target's path with the seeded names put in. */
const pathOf = (path: string): string =>
	path
		.replace(":org", seeded?.org.slug ?? "")
		.replace(":project", projectKey)
		.replace(":workspace", seeded?.workspace?.slug ?? "")
		.replace(":container", seeded?.container?.slug ?? "")
		.replace(":item", itemKey)
		.replace(":conversation", chat?.conversation ?? "")
		.replace(":thread", chat?.thread ?? "")
		.replace(":inviteToken", seeded?.inviteUrl.split("/invite/")[1] ?? "")
		.replace(":runner", seeded?.runners.online.id ?? "");

// A page for link blocks to preview, for the targets that put its address (`{fixture}`) on a canvas.
const fixture = withStack && targets.some((t) => t.steps?.some((step) => step.fill?.[1].includes("{fixture}"))) ? servePreviewFixture() : undefined;

mkdirSync(outDir, { recursive: true });
if (marketing) mkdirSync(join(root, "apps", "web", "static", "marketing"), { recursive: true });
const browser = await chromium.launch({
	executablePath: process.env.CHROMIUM_PATH || undefined,
	args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars"],
});

interface Shot {
	target: string;
	viewport: string;
	theme: string;
	file: string;
	consoleErrors: string[];
	overflowPx: number;
	/** Design rules a screenshot can check: more than one accent-filled button, a primary under 44px, arrows or capitals in labels. */
	designIssues: string[];
	/** Visible text set below Pane's minimum, `--text-xs` (the board's zoomed layer aside, which follows the zoom). */
	smallText: string[];
	/** Bars marked `data-no-clip` whose content is wider than they are, and by how much. */
	clipped: string[];
	/** On the mobile viewport: controls under 44×44px inside a `data-tap-region`. */
	smallTargets: string[];
	/** axe's findings, with `--audit`: rule, impact and where. */
	violations: { id: string; impact: string | null; help: string; targets: string[] }[];
}
const shots: Shot[] = [];
/** The manifest so far, written after every shot (`done` once the run ends), so a run stopped half way still leaves one. */
const writeManifest = (done: boolean) => writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify({ runId, baseUrl, done, shots }, null, 2)}\n`);

/** The name a split pane's frame has (`SPLIT_FRAME` in `lib/workspace/layout.svelte.ts`): the page draws only itself and its chat. */
const SPLIT_FRAME = "yard-split";
/** The tallest full-page shot: Chromium cannot draw a texture past 16384px, and a taller page (the API reference) fails. */
const MAX_SHOT_PX = 16_000;

for (const target of targets) {
	const viewports = target.pane ? [{ id: "pane", width: target.pane[0], height: target.pane[1] }] : VIEWPORTS;
	for (const viewport of viewports) {
	for (const theme of THEMES) {
		if ((viewportFilter && viewport.id !== viewportFilter) || (target.only && !target.pane && target.only !== viewport.id) || (target.theme && target.theme !== theme) || (themeFilter && theme !== themeFilter)) continue;
		// A pane's steps are taken in the desktop window, where the sidebar and the tabs are.
		const narrowTo = target.narrow ?? narrow;
		const size = target.pane ? { width: VIEWPORTS[0].width, height: VIEWPORTS[0].height } : narrowTo && viewport.id === "desktop" ? { width: narrowTo, height: 1024 } : { width: viewport.width, height: viewport.height };
		const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, colorScheme: theme, hasTouch: !!target.touch });
		if (seeded && target.as) {
			const [name, value] = seeded.cookies[target.as].split("=");
			await context.addCookies([{ name: name!, value: value!, domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
			// The bottom panel (terminal, git) is kept with the person, not the browser: a shot that opened it would leave it
			// open for every later one, where "Terminal" then closes it. Each shot starts with it closed.
			if (stack) await context.request.patch(`${stack.apiUrl}/v1/auth/me/preferences`, { data: { layout: { panel: null } }, headers: { origin: new URL(baseUrl!).origin } }).catch(() => {});
		}
		// Top window only: a sandboxed frame (a view's `frame`) may not read storage. A tab opens as a list under 900px. The shots of the board are of the canvas, at both sizes; the list has targets of its own.
		if (!target.id.startsWith("workspace-list")) await context.addInitScript(() => window === window.top && localStorage.setItem("yard:board-view-default", "canvas"));
		// The bare workspace address opens Home for a browser that has not been here; the board's shots open it for the board.
		// Boards open on their docs; the board's old canvas (`?canvas=1`) is what the canvas shots are of.
		if (!target.docs) await context.addInitScript(() => window === window.top && localStorage.setItem("yard:library-canvas", "1"));
		const page = await context.newPage();
		const consoleErrors: string[] = [];
		page.on("console", (msg) => {
			if (msg.type() !== "error") return;
			// "Failed to load resource" does not say which: the address it was for is added.
			const failedPath = msg.text().startsWith("Failed to load resource") && msg.location().url ? new URL(msg.location().url).pathname : "";
			// A terminal asks for a ticket straight to the runner and is told 409 where the runner has no address of its
			// own (the demo stack's has none); it then uses the relay. That refusal is the expected answer, not a broken page.
			if (/^\/v1\/workspaces\/[^/]+\/direct$/.test(failedPath) && msg.text().includes("409")) return;
			consoleErrors.push(failedPath ? `${msg.text()}: ${failedPath}` : msg.text());
		});
		page.on("pageerror", (err) => consoleErrors.push(String(err)));
		const path = pathOf(target.path);
		// A page that needs no stack (the public site) is ready once it has loaded and its `waitFor` shows: its status
		// line and session check may keep the network busy, so "network idle" may never come.
		// Live pages keep polling and streaming. The target's own selector proves it is ready.
		const settled = target.needsStack ? "domcontentloaded" : "load";
		// The site's status line reads Yard's own status page only in a build that names one (VITE_PUBLIC_STATUS_SLUG),
		// which a seeded stack has none of: answered here for such a build, so the browser logs no 404 (without an answer
		// the site shows a plain "Status" link). Registered before the target's mocks, so a target's own answer wins.
		await page.route(
			(url) => /^\/v1\/status\/[^/]+\/summary\.json$/.test(url.pathname),
			(route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "operational" }), headers: { "access-control-allow-origin": "*" } }),
		);
		// Stand-in API answers (see `mocks` in targets.ts), with the CORS headers a credentialed cross-origin call needs.
		// `{projectId}` in an answer is the seeded project's id, so what the page looks up by it is found.
		for (const mock of target.mocks ?? []) {
			const pattern = new RegExp(mock.path);
			const body = JSON.stringify(mock.body).replaceAll("{projectId}", seeded?.workspace?.id ?? "").replaceAll("{orgId}", seeded?.org.id ?? "");
			await page.route(
				(url) => pattern.test(url.pathname) && (mock.query === undefined || (mock.query === "" ? url.search === "" : url.search.includes(mock.query))),
				(route) =>
					route.request().method() === (mock.method ?? "GET")
						? route.fulfill({ status: mock.status ?? 200, contentType: "application/json", body, headers: { "access-control-allow-origin": new URL(baseUrl!).origin, "access-control-allow-credentials": "true" } })
						: route.fallback(),
			);
		}
		// A target whose page or steps cannot be reached is a failure of its own: the run goes on to the others.
		// What `{viewport}` in a step stands for: unique per shot, so the light and the dark run do not collide.
		const shot = `${viewport.id}-${theme}`;
		try {
			await page.goto(baseUrl + path, { waitUntil: settled });
			type Step = NonNullable<typeof target.steps>[number];
			// `unless`: its steps only when nothing matches its selector when it is reached (an earlier shot made it already).
			const run = async (list: readonly Step[]): Promise<void> => {
				for (const step of list) {
					if (step.unless) {
						await page.waitForTimeout(1500);
						if ((await page.locator(step.unless[0]).count()) === 0) await run(step.unless[1]);
						continue;
					}
					await one(step);
				}
			};
			const one = async (step: Step): Promise<void> => {

				if (step.store) {
					// A `*` in the key is this person and workspace, as the open tabs' key has them (`yard:layout:*`).
					// Set as the next page starts: the page going away saves what it holds (its tabs, its layout) on top.
					const [wanted, value] = step.store;
					const own = wanted.includes("*") ? await page.evaluate(() => Object.keys(localStorage).find((at) => at.startsWith("yard:tabs:"))?.slice("yard:tabs:".length) ?? null) : null;
					const key = own ? wanted.replace("*", own) : wanted;
					await page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, value] as const);
					// Once: a later reload keeps what the page did since.
					const mark = `capture:store:${Math.random()}`;
					await page.addInitScript(([key, value, mark]) => {
						if (window !== window.top || sessionStorage.getItem(mark)) return;
						sessionStorage.setItem(mark, "1");
						localStorage.setItem(key, value);
					}, [key, value, mark] as const);
					await page.reload({ waitUntil: settled });
				}
				if (step.click) await page.click(step.click.replace("{viewport}", shot));
				if (step.clickIfPresent && (await page.locator(step.clickIfPresent).count()) > 0) await page.click(step.clickIfPresent);
				if (step.clickIfVisible && (await page.locator(step.clickIfVisible).first().isVisible())) await page.click(step.clickIfVisible);
				if (step.clickThrough) await page.locator(step.clickThrough).dispatchEvent("click");
				if (step.shiftClick) await page.click(step.shiftClick.replace("{viewport}", shot), { modifiers: ["Shift"] });
				if (step.ctrlClick) await page.click(step.ctrlClick.replace("{viewport}", shot), { modifiers: ["Control"] });
				if (step.rightClick) await page.click(step.rightClick, { button: "right" });
				if (step.rightClickAt) {
					// A negative coordinate counts from the far edge.
					const [selector, x, y] = step.rightClickAt;
					const box = await page.locator(selector).first().boundingBox();
					await page.click(selector, { button: "right", position: { x: x < 0 ? (box?.width ?? 0) + x : x, y: y < 0 ? (box?.height ?? 0) + y : y } });
				}
				if (step.clickOr) {
					const [selector, opener, item] = step.clickOr;
					if (await page.locator(selector).first().isVisible()) await page.click(selector);
					else {
						await page.click(opener);
						await page.click(item);
					}
				}
				if (step.press) await page.keyboard.press(step.press);
				if (step.hover) await page.hover(step.hover);
				// A drag from one element (its own dragstart fills the payload) held over another, not dropped: what the target
				// says before the drop. Headless Chromium starts no HTML drag from mouse moves, so the events are dispatched.
				// The optional third value is where on the target, as shares of its width and height (else its middle).
				if (step.dragHold) {
					const [from, to, offset] = step.dragHold;
					await page.waitForSelector(to);
					await page.locator(from).first().evaluate((node, [to, offset]) => {
						const data = new DataTransfer();
						node.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
						const target = document.querySelector(to as string)!;
						const box = target.getBoundingClientRect();
						const [x, y] = (offset as [number, number] | undefined) ?? [0.5, 0.5];
						const at = { clientX: box.left + box.width * x, clientY: box.top + box.height * y };
						for (const kind of ["dragenter", "dragover"]) target.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data, ...at }));
					}, [to, offset] as const);
				}
				// The app's own drag payload (`application/x-yard-item`), dragged over a target (`dragOver`) or dropped on it (`drop`).
				for (const [selector, items, kinds] of [step.dragOver && [step.dragOver[0], step.dragOver[1], ["dragstart", "dragenter", "dragover"]], step.drop && [step.drop[0], step.drop[1], ["dragstart", "dragenter", "dragover", "drop", "dragend"]]].filter(Boolean) as [string, unknown[], string[]][]) {
					await page.locator(selector).first().evaluate((node, [items, kinds]) => {
						const data = new DataTransfer();
						data.setData("application/x-yard-item", JSON.stringify(items));
						for (const kind of kinds as string[]) node.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
					}, [items, kinds] as const);
				}
				if (step.fill) await page.fill(step.fill[0], step.fill[1].replace("{viewport}", shot).replace("{fixture}", fixture?.url ?? ""));
				// Text pasted where the focus is in the element (an editor reads pasted Markdown).
				if (step.paste)
					await page.locator(step.paste[0]).first().evaluate((node, text) => {
						(node as HTMLElement).focus();
						const data = new DataTransfer();
						data.setData("text/plain", text);
						node.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
					}, step.paste[1]);
				if (step.waitFor) await page.waitForSelector(step.waitFor.replace("{viewport}", shot), { timeout: step.long ? 90_000 : 15_000 });
				if (step.gone) await page.waitForSelector(step.gone, { state: "detached", timeout: 15_000 });
			};
			await run(target.steps ?? []);
			// The page the steps reached, as a pane of that size draws it: a frame's name outlives the reload.
			if (target.pane) {
				await page.evaluate((name) => (window.name = name), SPLIT_FRAME);
				await page.setViewportSize({ width: viewport.width, height: viewport.height });
				await page.reload({ waitUntil: settled });
				await run(target.paneSteps ?? []);
			}
			await page.waitForSelector(target.waitFor, { timeout: target.marketing ? 120_000 : 15_000 });
		} catch (err) {
			const file = `${target.id}.${viewport.id}.${theme}.png`;
			await page.screenshot({ path: join(outDir, file) }).catch(() => {});
			shots.push({ target: target.id, viewport: viewport.id, theme, file, consoleErrors: [`not reached: ${String(err).split("\n")[0]}`, ...consoleErrors], overflowPx: 0, clipped: [], smallTargets: [], smallText: [], designIssues: [], violations: [] });
			writeManifest(false);
			await context.close();
			continue;
		}
		await page.evaluate(() => document.fonts.ready);
		const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
		// The page-wide check above misses content cut off inside a bar: each bar that must not scroll is checked on its own.
		const clipped = await page.evaluate(() =>
			[...document.querySelectorAll<HTMLElement>("[data-no-clip]")]
				.filter((el) => el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 1)
				.map((el) => `${el.dataset.noClip || el.tagName.toLowerCase()} clips ${el.scrollWidth - el.clientWidth}px`),
		);
		// The design-system catalog shows every component at its own size, a phone's or not: it is a gallery, not a view of the product.
		const smallTargets =
			viewport.id === "mobile" && !path.startsWith("/design-system")
				? await page.evaluate(() => {
						const found: string[] = [];
						for (const region of document.querySelectorAll<HTMLElement>("[data-tap-region]")) {
							if (region.getClientRects().length === 0) continue;
							for (const el of region.querySelectorAll<HTMLElement>("button, a[href], [role='button'], [role='tab'], [role='menuitem'], [role='radio'], summary, input:not([type='hidden']), select, textarea")) {
								const r = el.getBoundingClientRect();
								const style = getComputedStyle(el);
								if (r.width === 0 || r.height === 0 || style.visibility === "hidden" || Number(style.opacity) === 0 || el.closest("[inert], [hidden]")) continue;
								// A link inside running text is sized by its text.
								if (el.tagName === "A" && el.parentElement?.closest("p, li, dd, td, blockquote, figcaption") && !el.closest("nav")) continue;
								if (r.width < 43.5 || r.height < 43.5) {
									const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
									found.push(`${region.dataset.tapRegion}: <${el.tagName.toLowerCase()}> "${name}" ${Math.round(r.width)}×${Math.round(r.height)}`);
								}
							}
						}
						return [...new Set(found)].slice(0, 16);
					})
				: [];
		// No text below Pane's minimum: the smallest step of its type scale. The board's layer is scaled by its zoom, so it is left out,
		// and so are the marks Pane sizes itself in its component CSS (avatar initials, count badges, key hints), which are not text runs.
		const smallText = await page.evaluate(() => {
			const found: string[] = [];
			const min = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--text-xs")) || 11;
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node && found.length < 8; node = walker.nextNode()) {
				const text = node.textContent?.trim();
				const el = node.parentElement;
				if (!text || !el || el.closest("[data-canvas-layer], svg, [aria-hidden='true'], .xterm, .monaco-editor, [inert], .p-avatar, .p-count, .p-kbd")) continue;
				const size = parseFloat(getComputedStyle(el).fontSize);
				const rect = el.getBoundingClientRect();
				if (size < min - 0.05 && rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== "hidden") found.push(`${size}px "${text.slice(0, 40)}" in <${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 60)}">`);
			}
			return found;
		});
		const designIssues = await page.evaluate((phone) => {
			const issues: string[] = [];
			const visible = (el: Element) => {
				const r = el.getBoundingClientRect();
				const st = getComputedStyle(el);
				return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && !el.closest("[inert], [aria-hidden='true']") && r.bottom > 0 && r.top < innerHeight;
			};
			const probe = document.createElement("span");
			probe.style.color = "var(--accent)";
			document.body.append(probe);
			const accent = getComputedStyle(probe).color;
			probe.remove();
			// The current place in navigation is a lichen fill too (`aria-current`, a selected tab): it is where you are, not an action.
			// So is a menu's highlighted or checked item (the scope menu's current project): the menu's place, not a primary.
			const controls = [...document.querySelectorAll("button, a, [role='button'], summary")].filter((el) => visible(el) && !el.matches("[aria-current], [aria-selected='true'], [role^='menuitem'], [role='option']"));
			// With a modal dialog open, the view is the topmost dialog: what is behind it does not count towards its one accent.
			const zOf = (el: Element) => {
				let z = 0;
				for (let at: Element | null = el; at; at = at.parentElement) z = Math.max(z, Number.parseInt(getComputedStyle(at).zIndex) || 0);
				return z;
			};
			const dialogs = [...document.querySelectorAll("[role='dialog'][aria-modal='true'], [role='alertdialog']")].filter(visible);
			// A dialog that has the focus (a popover such as "Save to history") is the view too, while it is open.
			const focused = document.activeElement?.closest("[role='dialog']") ?? null;
			const top = focused ?? dialogs.reduce<Element | null>((best, el) => (!best || zOf(el) >= zOf(best) ? el : best), null);
			// Only what can be seen: a button under a window over it (the explorer over the selection bar) is not in the view.
			const onTop = (el: Element) => {
				const r = el.getBoundingClientRect();
				const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
				return !hit || el === hit || el.contains(hit);
			};
			const filled = controls.filter((el) => (!top || top.contains(el)) && getComputedStyle(el).backgroundColor === accent && (el.textContent ?? "").trim().length > 1 && onTop(el));
			// The design-system catalog shows every variant side by side: it is a gallery, not one view of the product.
			if (filled.length > 1 && !location.pathname.startsWith("/design-system")) issues.push(`${filled.length} accent-filled buttons: ${filled.map((el) => `"${el.textContent?.trim().slice(0, 30)}"`).join(", ")}`);
			// A primary is a touch target on a phone (`--row-touch`); on a desktop it is a row's height, as Pane draws it.
			if (phone) for (const el of filled) if (el.getBoundingClientRect().height < 43.5) issues.push(`primary "${el.textContent?.trim().slice(0, 30)}" is ${Math.round(el.getBoundingClientRect().height)}px tall`);
			const ACRONYM = /^(API|CLI|PR|PRS|URL|SSH|GPU|CPU|ID|S3|R2|GCS|AI|UI|OK|HTTP|HTTPS|JSON|HTML|UTC|CSV|PDF|SVG|PNG|TLS|DNS|IP|AWS|GB|MB|KB|RAM|OS|SDK|MCP|OAUTH|TOTP|QR|CI|YAML|VS|HEAD|README|SPEC|MD)$/;
			for (const el of controls.concat([...document.querySelectorAll("label, th, h1, h2, h3, h4, legend, [role='tab'], [role='menuitem']")].filter(visible))) {
				if (el.closest("pre, code, .font-mono, [data-canvas-layer] .paper-doc, .prose, kbd")) continue;
				const text = (el as HTMLElement).innerText?.trim() ?? "";
				if (/[→←↗]/.test(text)) issues.push(`arrow in "${text.slice(0, 40)}"`);
				const words = text.split(/[^A-Za-z]+/).filter((w) => w.length >= 3 && w === w.toUpperCase() && /[A-Z]/.test(w) && !ACRONYM.test(w));
				if (words.length >= 1 && !/[a-z]/.test(text)) issues.push(`capitals in "${text.slice(0, 40)}"`);
				if (getComputedStyle(el).textTransform === "uppercase") issues.push(`text-transform uppercase on "${text.slice(0, 40)}"`);
			}
			return [...new Set(issues)].slice(0, 12);
		}, viewport.id === "mobile");
		const violations: Shot["violations"] = [];
		if (audit) {
			const result = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
			for (const v of result.violations) {
				let nodes = v.nodes.map((n) => n.target.join(" "));
				// The board's layer follows its zoom, as with small text: zoomed out, its controls shrink with everything else.
				// A control partly under an open menu, list or dialog is not one to hit while that is open: axe measures only what shows of it.
				const exempt = (s: string) => {
					const el = document.querySelector(s);
					if (!el) return false;
					if (el.closest("[data-canvas-layer]")) return true;
					const r = el.getBoundingClientRect();
					return [...document.querySelectorAll("[role='menu'], [role='listbox'], [role='dialog']")].some((o) => {
						if (o.contains(el)) return false;
						const b = o.getBoundingClientRect();
						return b.width > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
					});
				};
				// Low contrast says by how much and in which colours, so the fix can be found without a second run.
				if (v.id === "color-contrast")
					nodes = v.nodes.map((n) => {
						const data = (n.any[0]?.data ?? {}) as { contrastRatio?: number; fgColor?: string; bgColor?: string };
						return `${n.target.join(" ")} (${data.contrastRatio}:1, ${data.fgColor} on ${data.bgColor})`;
					});
				// The structural rules say what is wrong with the element (the child that is not allowed, the control inside).
				else if (v.id === "aria-required-children" || v.id === "nested-interactive" || v.id === "aria-required-parent")
					nodes = v.nodes.map((n) => `${n.target.join(" ")} (${(n.failureSummary ?? "").split("\n").slice(1, 3).map((l) => l.trim()).join(" ")})`);
				if (v.id === "target-size") nodes = (await Promise.all(nodes.map(async (sel) => ((await page.evaluate(exempt, sel).catch(() => false)) ? null : sel)))).filter((sel): sel is string => !!sel);
				if (nodes.length) violations.push({ id: v.id, impact: v.impact ?? null, help: v.help, targets: nodes.slice(0, 5) });
			}
		}
		const file = `${target.id}.${viewport.id}.${theme}.png`;
		// A view's frame has an opaque origin, and Chromium paints a cross-origin frame only while it is on screen: a
		// full-page shot leaves one below the fold blank. With frames on the page, the window is as tall as the page.
		const frames = !target.marketing && (await page.locator("[data-view-frame]").count()) > 0;
		if (frames) {
			await page.setViewportSize({ width: size.width, height: Math.min(MAX_SHOT_PX, Math.max(size.height, await page.evaluate(() => document.documentElement.scrollHeight))) });
			await page.waitForTimeout(300);
		}
		const tall = !target.marketing && (await page.evaluate(() => document.documentElement.scrollHeight)) > MAX_SHOT_PX;
		await page.screenshot({ path: join(outDir, file), fullPage: !target.marketing, ...(tall ? { clip: { x: 0, y: 0, width: size.width, height: MAX_SHOT_PX } } : {}) });
		if (frames) await page.setViewportSize(size);
		// Marketing shots go where the site serves them from; the page itself drops the mouse first.
		if (target.marketing) {
			await page.mouse.move(0, 0);
			await page.screenshot({ path: join(root, "apps", "web", "static", "marketing", `${target.marketing}-${theme}.png`) });
		}
		if (args.includes("--split")) {
			const dir = join(outDir, `${target.id}.${viewport.id}.${theme}`);
			mkdirSync(dir, { recursive: true });
			for (const el of await page.locator("[data-component]").all()) {
				const name = await el.getAttribute("data-component");
				await el.screenshot({ path: join(dir, `${name}.png`) });
			}
		}
		shots.push({ target: target.id, viewport: viewport.id, theme, file, consoleErrors, overflowPx, clipped, smallTargets, smallText, designIssues, violations });
		writeManifest(false);
		await context.close();
	}
	}
}

await browser.close();
server?.stop(true);
await stack?.stop();
await fixture?.stop();

writeManifest(true);
mkdirSync(join(root, "test-results", "screenshots"), { recursive: true });
writeFileSync(join(root, "test-results", "screenshots", "latest.json"), `${JSON.stringify({ runId, dir: outDir }, null, 2)}\n`);

const failed = shots.filter((s) => s.consoleErrors.length > 0 || s.overflowPx > 1 || s.clipped.length > 0 || s.smallTargets.length > 0 || s.violations.length > 0 || s.smallText.length > 0 || (audit && s.designIssues.length > 0));
for (const s of shots) {
	const flags = [s.consoleErrors.length ? `${s.consoleErrors.length} console error(s)` : "", s.overflowPx > 1 ? `overflows by ${s.overflowPx}px` : "", s.clipped.length ? `${s.clipped.length} clipped bar(s)` : "", s.smallTargets.length ? `${s.smallTargets.length} tap target(s) under 44px` : "", s.violations.length ? `${s.violations.length} accessibility violation(s)` : "", s.smallText.length ? "text below Pane's minimum" : "", audit && s.designIssues.length ? `${s.designIssues.length} design rule(s)` : ""].filter(Boolean);
	console.log(`${flags.length ? "✗" : "✓"} ${s.file}${flags.length ? `: ${flags.join(", ")}` : ""}`);
	for (const e of s.consoleErrors.slice(0, 3)) console.log(`    ${e}`);
	for (const t of s.smallText) console.log(`    ${t}`);
	for (const c of s.clipped) console.log(`    ${c}`);
	for (const t of s.smallTargets) console.log(`    ${t}`);
	if (audit) for (const d of s.designIssues) console.log(`    ${d}`);
	for (const v of s.violations) console.log(`    ${v.id} (${v.impact}): ${v.help}\n      ${v.targets.join("\n      ")}`);
}
console.log(`\n${shots.length} screenshot(s) in ${outDir}`);
if (failed.length) process.exit(1);
