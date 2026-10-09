import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { Glob } from "bun";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { byId, journey, openCanvas, toast } from "./helpers.ts";

/**
 * Two writers, one file: a note saved by two people from the same starting
 * point, and a picture changed both in a project and in the workspace and
 * then copied back. Neither is overwritten: the canvas, the footer and the
 * review page say so, the text is settled hunk by hunk, the picture by
 * looking at both versions.
 */
let e2e: E2E;
let page: Page;
let home: string;
let project: string;
let slug: string;
let wsId: string;
const T = { timeout: 15_000 };
const pages = () => [page];
const shots = join(import.meta.dir, "..", "test-results", "screenshots", "conflicts-e2e");

/** A small PNG of one colour, so the three versions of a picture can be told apart. */
function solidPng(r: number, g: number, b: number, width = 48, height = 32): Buffer {
	const crcTable = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (buf: Buffer) => {
		let c = 0xffffffff;
		for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
		const sum = Buffer.alloc(4);
		sum.writeUInt32BE(crc(body));
		return Buffer.concat([length, body, sum]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 2;
	const rows = Buffer.alloc((width * 3 + 1) * height);
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([r, g, b], y * (width * 3 + 1) + 1 + x * 3);
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const conflictsOpen = async () => (await e2e.api<{ conflicts: { id: string; path: string; kind: string }[] }>("alex", `/v1/workspaces/${wsId}/conflicts`)).conflicts;
const readFile = async (path: string) => (await e2e.api<{ content: string }>("alex", `/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${encodeURIComponent(path)}`)).content;

beforeAll(async () => {
	e2e = await startE2E();
	wsId = e2e.seeded.workspace!.id;
	slug = e2e.seeded.container!.slug;
	const spec = [...new Glob(`**/${slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0];
	if (!spec) throw new Error("the seeded project has no directory on the runner");
	project = dirname(spec);
	home = dirname(project);
	mkdirSync(shots, { recursive: true });
	page = await openCanvas(e2e, "alex");
	// The chat floats over the right of every page, open at first; the review page wants its whole width, so it is minimised, as a person would.
	await page.locator("[data-chat-window='open']").getByRole("button", { name: "Minimise chat" }).click();
	await page.locator("[data-chat-window='minimised']").waitFor({ timeout: 5000 });
}, 120_000);
afterAll(() => e2e?.stop());

describe("a note two people saved from the same starting point", () => {
	const notePath = () => `canvas/${e2e.seeded.blocks!.brief}.md`;

	test(
		"is not overwritten: the canvas and the footer mark it, and it is settled hunk by hunk",
		journey("conflicts-text", pages, async () => {
			const base = await readFile(notePath());
			expect(base).toContain("## Bulk select in the asset library");
			// Hannah saves first; Alex, who opened the same text, saves after her.
			const hannahs = base.replace("## Bulk select in the asset library", "## Bulk select in the asset library (v2)").replace("- Delete\n", "- Delete, with Undo\n");
			const alexs = base.replace("## Bulk select in the asset library", "## Bulk select for big libraries").replace("Let people select a batch", "Let people select a batch with Shift").replace("- Delete\n", "- Delete for everyone\n");
			await e2e.api("hannah", `/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${notePath()}`, { method: "PUT", json: { content: hannahs, base } });
			const saved = await e2e.api<{ merged: boolean; conflict: { id: string; blockId: string | null } | null }>("alex", `/v1/workspaces/${wsId}/fs/file?scope=workspace&path=${notePath()}`, { method: "PUT", json: { content: alexs, base } });
			expect(saved.conflict?.blockId).toBe(e2e.seeded.blocks!.brief);
			// Hannah's text stays in the note until someone decides.
			await page.locator(`[data-bid="${e2e.seeded.blocks!.brief}"]`).filter({ hasText: "(v2)" }).waitFor(T);

			const badge = byId(page, e2e.seeded.blocks!.brief).locator("[data-block-badge]");
			await badge.filter({ hasText: "Conflict" }).waitFor(T);
			await page.locator("[data-footer-conflicts]").filter({ hasText: "1 conflict" }).waitFor(T);
			await badge.click();

			await page.waitForURL(/\/conflicts\?id=cfl_/, T);
			const view = page.locator(`[data-conflict="${saved.conflict!.id}"]`);
			await view.waitFor(T);
			await expect(view.locator("[data-conflict-hunk]").count()).resolves.toBe(2);
			// Alex's change to the paragraph touched nothing Hannah changed: it merged by itself.
			await expect(view.locator("[data-conflict-context='merged']").filter({ hasText: "with Shift" }).count()).resolves.toBe(1);
			// Each side shows what it removed and what it added.
			await expect(view.locator("[data-conflict-hunk='1'] [data-hunk-side='ours']").innerText()).resolves.toContain("(v2)");
			await expect(view.locator("[data-conflict-hunk='1'] [data-hunk-side='theirs']").innerText()).resolves.toContain("for big libraries");
			await page.screenshot({ path: join(shots, "text-desktop.png"), fullPage: true });

			const save = view.locator("[data-conflict-save] button", { hasText: "Save result" });
			expect(await save.isDisabled()).toBe(true);
			await view.locator("[data-conflict-hunk='1'] [data-hunk-pick='theirs']").click();
			await view.locator("[data-conflict-hunk='2'] [data-hunk-pick='custom']").click();
			const text = view.locator("[data-conflict-hunk='2'] [data-hunk-text]");
			await text.fill("- Delete, with Undo, for everyone\n");
			await view.locator("[data-conflict-save]").filter({ hasText: "2 of 2 decided" }).waitFor(T);
			await save.click();

			await toast(page, "Conflict resolved").waitFor(T);
			await page.locator("[data-conflicts-empty]").waitFor(T);
			const expected = base.replace("## Bulk select in the asset library", "## Bulk select for big libraries").replace("Let people select a batch", "Let people select a batch with Shift").replace("- Delete\n", "- Delete, with Undo, for everyone\n");
			await until("the result in the note", () => readFile(notePath()), (content) => content === expected);
			expect(await conflictsOpen()).toEqual([]);
			const history = await e2e.api<{ commits: { message: string; author: string }[] }>("alex", `/v1/workspaces/${wsId}/history`);
			expect(history.commits[0]!.message).toStartWith("Resolved conflict in");
			expect(history.commits[0]!.author).toBe("Alex Kim");

			// Back on the canvas the note has the result and no badge.
			await page.locator("[data-view='conflicts'] a", { hasText: "Back to canvas" }).click();
			await byId(page, e2e.seeded.blocks!.brief).filter({ hasText: "for big libraries" }).waitFor(T);
			await expect(byId(page, e2e.seeded.blocks!.brief).locator("[data-block-badge]").filter({ hasText: "Conflict" }).count()).resolves.toBe(0);
			await expect(page.locator("[data-footer-conflicts]").count()).resolves.toBe(0);
		}),
		90_000,
	);
});

describe("a picture changed in a project and in the workspace", () => {
	const before = solidPng(120, 120, 130);
	const workspaceVersion = solidPng(40, 160, 90);
	const projectVersion = solidPng(200, 80, 60);

	test(
		"copied back, it shows Before and both versions side by side; the incoming one is kept",
		journey("conflicts-image", pages, async () => {
			mkdirSync(join(home, "uploads"), { recursive: true });
			writeFileSync(join(home, "uploads", "hero.png"), before);
			const copied = await e2e.api<{ path: string }>("alex", `/v1/workspaces/${wsId}/fs/transfer`, { json: { from: { scope: "workspace", path: "uploads/hero.png" }, to: { scope: "container", container: slug }, dir: "uploads" } });
			expect(copied.path).toBe("uploads/hero.png");
			// The project's agent repaints it; someone in the workspace does too.
			writeFileSync(join(project, "uploads", "hero.png"), projectVersion);
			writeFileSync(join(home, "uploads", "hero.png"), workspaceVersion);
			const back = await e2e.api<{ path: string; conflicts?: { id: string; kind: string }[] }>("alex", `/v1/workspaces/${wsId}/fs/transfer`, {
				json: { from: { scope: "container", container: slug, path: "uploads/hero.png" }, to: { scope: "workspace" }, dir: "uploads" },
			});
			expect(back.path).toBe("uploads/hero.png");
			const conflict = back.conflicts![0]!;
			expect(conflict.kind).toBe("image");
			expect(readFileSync(join(home, "uploads", "hero.png")).equals(workspaceVersion)).toBe(true);

			await page.locator("[data-footer-conflicts]").filter({ hasText: "1 conflict" }).click(T);
			await page.waitForURL(/\/conflicts/, T);
			const view = page.locator(`[data-conflict="${conflict.id}"]`);
			await view.waitFor(T);
			for (const version of ["base", "ours", "theirs"]) {
				await until(`the ${version} picture`, () => view.locator(`[data-conflict-version='${version}'] img`).evaluate((img) => (img as HTMLImageElement).naturalWidth), (width) => width === 48);
			}
			await page.screenshot({ path: join(shots, "image-desktop.png"), fullPage: true });

			// On a phone: the list first, then the conflict on its own page.
			const phone = await e2e.open("alex", `/:org/w/:workspace/conflicts`, { width: 390, height: 844 });
			await phone.locator(`[data-conflict-row="${conflict.id}"]`).waitFor(T);
			await phone.screenshot({ path: join(shots, "list-mobile.png"), fullPage: true });
			await phone.locator(`[data-conflict-row="${conflict.id}"]`).click();
			await phone.locator(`[data-conflict="${conflict.id}"] [data-conflict-version='theirs'] img`).waitFor(T);
			await phone.screenshot({ path: join(shots, "image-mobile.png"), fullPage: true });
			await phone.close();

			await view.getByRole("button", { name: "Keep theirs" }).click();
			await page.locator("[data-conflicts-empty]").waitFor(T);
			expect(await conflictsOpen()).toEqual([]);
			expect(readFileSync(join(home, "uploads", "hero.png")).equals(projectVersion)).toBe(true);
		}),
		90_000,
	);
});
