import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, showProjects } from "./helpers.ts";

/**
 * Publishing a port of a project's box (docs/previews.md, Publishing a port), as the chat asks about it: a server the
 * agent starts listens after the chat is open, so the chat asks under its background work (Publish…, Open privately,
 * ×, Don't ask in this project). The test stack's runner has no hosting, so Publish… says why it cannot publish and
 * links to the runner settings, while the port still opens privately. "Don't ask in this project" is kept on the
 * account. The second journey stands in for a hosting runner in the browser (the previews list offers one, and the
 * publish call answers as it would): Publish in the dialog, then the chat confirms it, the row says where it is, and the
 * Apps tab counts it. The publishing itself (routes, relay, sign-in, edge names) is covered by
 * `apps/api/src/lib/published-ports.test.ts`, `apps/runner/src/hosting/published.test.ts` and
 * `apps/runner/src/published-edge.test.ts`.
 */
let e2e: E2E;
let alex: Page;
let workspaceId: string;

beforeAll(async () => {
	e2e = await startE2E();
	workspaceId = e2e.seeded.workspace!.id;
	alex = await openCanvas(e2e, "alex");
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const T = { timeout: 30_000 };

describe("publishing a port", () => {
	test(
		"the chat asks about a port that starts listening; without hosting the dialog says why, and Don't ask is kept",
		journey("publish-port", () => [alex], async () => {
			const port = 20_000 + Math.floor(Math.random() * 20_000);
			// The server starts listening a few seconds after the background work: once the chat already reads the ports.
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Publish a port", flow: "direct", instructions: `Publish a port\n@@bg sh -c "sleep 10; exec python3 -m http.server ${port} --bind 127.0.0.1"\n@@sleep 500\n@@say The server comes up in a moment.`, blockIds: [], repos: [] },
			});
			await showProjects(alex);
			await alex.locator(`[data-view='projects'] [data-container-row='${made.slug}'] button`).first().click();
			const chat = alex.locator("[data-sidebar='right']");
			await chat.locator("[data-chat-background]").waitFor(T);

			const notice = chat.locator(`[data-port-notice='${port}']`);
			await notice.waitFor({ timeout: 45_000 });
			expect(await notice.innerText()).toContain(`Port ${port} is listening in the box`);
			expect(await notice.locator("[data-port-notice-open]").count()).toBe(1);

			// No runner of this workspace hosts: the dialog says so and points at the runner settings.
			await notice.locator("[data-port-notice-publish] button").click();
			const dialog = alex.locator(`[data-publish-dialog='${port}']`);
			await dialog.locator("[data-publish-blocked='no_hosting_runner']").waitFor(T);
			expect(await dialog.innerText()).toContain(`port ${port} still opens privately`);
			expect(await dialog.getByRole("link", { name: "Open computer settings" }).getAttribute("href")).toContain("/runners");
			await dialog.getByRole("button", { name: "Cancel" }).click();
			await until("the dialog is closed", () => dialog.count(), (n) => n === 0);

			// Don't ask in this project: the notice goes, and the account keeps the choice.
			await notice.locator("[data-port-notice-quiet]").click();
			await until("the notice is gone", () => notice.count(), (n) => n === 0);
			await until(
				"the account keeps it",
				() => e2e.api<{ preferences: { previews?: { quiet?: string[] } } }>("alex", "/v1/auth/me/preferences"),
				(p) => !!p.preferences.previews?.quiet?.includes(made.id),
				10_000,
			);

			await chat.locator("[data-background-stop]").first().click();
			await until("the server is stopped", () => e2e.api<{ background: { state: string }[] }>("alex", `/v1/containers/${made.id}`), (c) => c.background.every((p) => p.state !== "running"));
		}),
		150_000,
	);

	test(
		"published as Public: the chat confirms it, the row says where it is, and the Apps tab counts it",
		journey("publish-port", () => [alex], async () => {
			const port = 20_000 + Math.floor(Math.random() * 20_000);
			const made = await e2e.api<{ id: string; slug: string }>("alex", `/v1/workspaces/${workspaceId}/containers`, {
				json: { title: "Publish it", flow: "direct", instructions: `Publish it\n@@bg sh -c "sleep 10; exec python3 -m http.server ${port} --bind 127.0.0.1"\n@@sleep 500\n@@say The server comes up in a moment.`, blockIds: [], repos: [] },
			});
			// The test stack's runner has no hosting: here the list offers one, and the publish call answers as it would.
			const host = `${made.slug}-${port}.apps.northport.dev`;
			let published: Record<string, unknown> | null = null;
			const publishing = { possible: true, reason: null, message: null, runner: { id: "rnr_hosting", name: "hetzner-fsn1", domains: ["apps.northport.dev"], edgeDomain: null, apps: 3, maxApps: 10 } };
			await alex.route(new RegExp(`/v1/containers/${made.id}/previews$`), async (route: Route) => {
				const res = await route.fetch();
				const body = (await res.json()) as { ports: { port: number; command: string; published: unknown; proposals: unknown[] }[]; publishing: unknown };
				body.publishing = publishing;
				for (const p of body.ports) {
					p.proposals = [{ label: `${made.slug}-${p.port}`, domain: "apps.northport.dev", edge: false }];
					p.published = published && p.port === port ? published : null;
				}
				await route.fulfill({ json: body });
			});
			await alex.route(new RegExp(`/v1/containers/${made.id}/previews/${port}/publish$`), async (route: Route) => {
				const sent = route.request().postDataJSON() as { label: string; domain: string; visibility: string; until: string };
				published = { port, url: `https://${host}`, host, label: sent.label, domain: sent.domain, edge: false, visibility: sent.visibility, until: sent.until, runner: { id: "rnr_hosting", name: "hetzner-fsn1" }, publishedBy: { id: "usr_alex", name: "Alex Kim" }, publishedAt: new Date().toISOString(), command: `python3 -m http.server ${port}` };
				await route.fulfill({ json: published });
			});

			await showProjects(alex);
			await alex.locator(`[data-view='projects'] [data-container-row='${made.slug}'] button`).first().click();
			const chat = alex.locator("[data-sidebar='right']");
			const notice = chat.locator(`[data-port-notice='${port}']`);
			await notice.waitFor({ timeout: 45_000 });
			await notice.locator("[data-port-notice-publish] button").click();
			const dialog = alex.locator(`[data-publish-dialog='${port}']`);
			await dialog.locator("[data-publish-runner]").waitFor(T);
			expect(await dialog.locator("[data-publish-runner]").innerText()).toContain("3 of 10 apps");
			expect(await dialog.locator("[data-publish-label]").inputValue()).toBe(`${made.slug}-${port}`);
			await dialog.getByText("Public", { exact: true }).click();
			await dialog.getByRole("button", { name: "Publish" }).click();
			await until("the dialog is closed", () => dialog.count(), (n) => n === 0);

			// The chat: the row says where it is, and one line confirms it to the person who published it.
			await chat.locator(`[data-background-published='${host}']`).waitFor(T);
			expect(await chat.locator(`[data-background-published='${host}']`).innerText()).toBe(`Public at ${host}`);
			const note = chat.locator(`[data-port-published-note='${port}']`);
			await note.waitFor(T);
			expect(await note.innerText()).toMatch(/^Published by you: anyone with the address can open it\. It stops when sh -c .*http\.server .* stops\.$/);
			expect(await notice.count()).toBe(0);

			// The project's Apps tab counts it as running in its badge.
			const badge = alex.locator("[data-view='container'] [data-project-tabs] [data-tab='apps'] [data-tab-status] [data-status]");
			await until("the Apps tab's badge counts the published port", () => badge.getAttribute("title").catch(() => ""), (title) => /^(Running|[1-9]\d* of \d+ running)/.test(title ?? ""), 20_000);

			await alex.unroute(new RegExp(`/v1/containers/${made.id}/previews$`));
			await chat.locator("[data-background-stop]").first().click();
			await until("the server is stopped", () => e2e.api<{ background: { state: string }[] }>("alex", `/v1/containers/${made.id}`), (c) => c.background.every((p) => p.state !== "running"));
		}),
		150_000,
	);
});
