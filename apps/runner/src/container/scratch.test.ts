import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { CONTAINER_EXCLUDE, ensureScratch } from "./lifecycle.ts";

const owner = { uid: process.getuid?.() ?? 0, gid: process.getgid?.() ?? 0, chown: false };
const homes: string[] = [];
const accountAt = (home: string) => ({ workspaceId: "ws_1", home }) as unknown as WorkspaceAccount;

afterEach(() => {
	for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function project(exclude?: string): string {
	const home = mkdtempSync(join(tmpdir(), "yard-scratch-"));
	homes.push(home);
	mkdirSync(join(home, "app", ".git", "info"), { recursive: true });
	if (exclude !== undefined) writeFileSync(join(home, "app", ".git", "info", "exclude"), exclude);
	return home;
}

describe("a project's scratch folder", () => {
	test("is never kept in history; screenshots and sources are", () => {
		const lines = CONTAINER_EXCLUDE.split("\n");
		expect(lines).toContain("/.yard/scratch/");
		expect(lines).toContain("!/.yard");
		expect(lines.some((line) => line.includes("screenshots") || line.includes("sources"))).toBe(false);
	});

	test("is made, and a project made before it gets the new exclude list", () => {
		const home = project("/*\n!/.yard\n/.yard/run/\n");
		ensureScratch(accountAt(home), "app", owner);
		expect(statSync(join(home, "app", ".yard", "scratch")).isDirectory()).toBe(true);
		expect(readFileSync(join(home, "app", ".git", "info", "exclude"), "utf8")).toBe(`${CONTAINER_EXCLUDE}\n`);
	});

	test("leaves what is in it and an up-to-date exclude list alone", () => {
		const home = project("custom\n/.yard/scratch/\n");
		mkdirSync(join(home, "app", ".yard", "scratch"), { recursive: true });
		writeFileSync(join(home, "app", ".yard", "scratch", "keep.txt"), "x");
		ensureScratch(accountAt(home), "app", owner);
		expect(readFileSync(join(home, "app", ".yard", "scratch", "keep.txt"), "utf8")).toBe("x");
		expect(readFileSync(join(home, "app", ".git", "info", "exclude"), "utf8")).toBe("custom\n/.yard/scratch/\n");
	});

	test("refuses a slug that is not one", () => {
		expect(() => ensureScratch(accountAt(project()), "../x", owner)).toThrow();
	});
});
