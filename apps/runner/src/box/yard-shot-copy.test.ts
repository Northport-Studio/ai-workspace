import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * `yard-shot` in a project's box keeps a copy of a picture saved outside the project in its `.yard/screenshots/`.
 * Runs the real tool (headless Chromium through playwright-core); skipped where no browser can start.
 */
const SHOT = join(import.meta.dir, "../../../../docker/box/yard-shot.ts");
const root = mkdtempSync(join(tmpdir(), "yard-shot-copy-"));
const home = join(root, "home");
const project = join(home, "workspace", "app");
mkdirSync(project, { recursive: true });
writeFileSync(join(root, "page.html"), "<h1>Hello</h1>");

afterAll(() => rmSync(root, { recursive: true, force: true }));

function shot(out: string): { ok: boolean; error?: string; copy?: string } {
	const run = Bun.spawnSync(["bun", SHOT, "file", join(root, "page.html"), "-o", out], { env: { ...process.env, HOME: home, YARD_CONTAINER: "app" }, stdout: "pipe", stderr: "pipe" });
	return JSON.parse(run.stdout.toString().trim().split("\n").at(-1) || "{}");
}

const browser = shot(join(root, "probe.png"));
const can = browser.ok === true;

describe("yard-shot in a project", () => {
	test.skipIf(!can)("a picture saved outside the project is copied to .yard/screenshots/, never over one there", () => {
		expect(browser.copy).toBe(".yard/screenshots/probe.png");
		const first = shot(join(root, "out", "x.png"));
		const second = shot(join(root, "out", "x.png"));
		expect(first.copy).toBe(".yard/screenshots/x.png");
		expect(second.copy).toBe(".yard/screenshots/x-2.png");
		expect(readdirSync(join(project, ".yard", "screenshots")).sort()).toEqual(["probe.png", "x-2.png", "x.png"]);
	});

	test.skipIf(!can)("a picture saved inside the project is only that file", () => {
		const inside = shot(join(project, "shots", "in.png"));
		expect(inside.ok).toBe(true);
		expect(inside.copy).toBeUndefined();
		expect(existsSync(join(project, ".yard", "screenshots", "in.png"))).toBe(false);
	});
});
