import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E } from "./harness.ts";
import { journey, keepShot, seededProject, WIDE } from "./helpers.ts";

/**
 * Photos (A39, A42): a project's Photos page shows its library and albums in the sidebar. An album made through the
 * API is listed under Albums and opens with its own empty state. On a phone the sidebar becomes a row of chips and
 * the page fits the 390px screen.
 */
let e2e: E2E;
let desk: Page | undefined;
let phone: Page | undefined;
let albumId = "";
let key = "";

const T = { timeout: 20_000 };
/** The project's Photos page: its scope is the project's key (`/<org>/<KEY>/photos`). */
const photos = () => `/${e2e.seeded.org.slug}/${key}/photos`;

beforeAll(async () => {
	e2e = await startE2E();
	const project = await seededProject(e2e);
	key = project.key;
	// Photos is off in a project until somebody turns it on (or it has photos already).
	await e2e.api("alex", `/v1/orgs/${e2e.seeded.org.id}/features/photos`, { method: "PUT", json: { enabled: true, project: project.id } });
	const made = await e2e.api<{ id: string }>("alex", `/v1/projects/${project.id}/albums`, { method: "POST", json: { title: "Site visit" } });
	albumId = made.id;
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

describe("photos", () => {
	test(
		"the library and an album open from the sidebar",
		journey("photos-desk", () => [desk], async () => {
			desk = await e2e.open("alex", photos(), WIDE);
			await desk.locator("[data-photos-app]").waitFor(T);
			await desk.locator("[data-photos-sidebar]").waitFor(T);
			await desk.locator("[data-photos-toolbar]").waitFor(T);
			// A new project has no photos yet.
			await desk.locator("[data-photos-empty]").waitFor(T);
			await keepShot(desk, "photos-empty");

			const album = desk.locator("[data-photos-sidebar] a", { hasText: "Site visit" }).first();
			await album.waitFor(T);
			await album.click();
			await desk.waitForURL(new RegExp(`[?&]album=${albumId}`), T);
			await desk.locator("[data-photos-empty]").waitFor(T);
			await keepShot(desk, "photos-album");
		}),
		90_000,
	);

	test(
		"on a phone the page fits the screen",
		journey("photos-phone", () => [phone], async () => {
			phone = await e2e.open("alex", photos(), { width: 390, height: 844 }, { touch: true });
			await phone.locator("[data-photos-app]").waitFor(T);
			await keepShot(phone, "photos-phone");
			const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
			expect(wide).toBeLessThanOrEqual(390);
		}),
		90_000,
	);
});
