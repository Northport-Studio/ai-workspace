<script lang="ts">
	import type { AppDeployEntry, AppLogEntry, HostedApp, HostedAppConfig } from "@yard/shared/contract";
	import { BottomSheet, PageShell } from "@yard/shared/ui";
	import AppPage from "#lib/apps/AppPage.svelte";
	import AppPanel from "#lib/apps/AppPanel.svelte";
	import AppsList from "#lib/apps/AppsList.svelte";
	import type { AppTab } from "#lib/apps/app-page.svelte.ts";

	/* Fixtures for a hosted app's own page (A71) and the Apps page on a phone (A73): apps, app.yaml, ports, volumes, starts. */
	let {
		kind = "AppPage",
		tab = "overview",
		phone = false,
		state = "live",
		sheet = true,
	}: { kind?: string; tab?: string; phone?: boolean; state?: string; sheet?: boolean } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const at = (min: number) => new Date(now + min * 60_000).toISOString();
	const t = (min: number) => now + min * 60_000;
	const noop = () => {};

	const APP = $derived<HostedApp>({
		id: "hap_tide",
		projectId: "p1",
		projectKey: "SHED",
		projectName: "Shed",
		name: "tide",
		title: "Tide",
		subdomain: "tide",
		url: "https://tide.northport.run",
		access: "password",
		persistence: "keep",
		stopAfterDays: 7,
		runsOn: { id: "eu2", name: "box-eu-2", online: true },
		status: state === "crashing" ? "crashing" : "live",
		error: state === "crashing" ? "The app exited with code 1 three times in a minute." : null,
		uptime: { days: Array.from({ length: 14 }, (_, i) => ({ day: at(-60 * 24 * (13 - i)).slice(0, 10), percent: i === 3 ? 82 : i === 9 ? null : 100 })), percent: 99.2 },
		updatedAt: at(-30),
	});
	const LIST = $derived<HostedApp[]>([
		APP,
		{ ...APP, id: "hap_ledger", name: "ledger", title: "Ledger", subdomain: "ledger", url: "https://ledger.northport.run", access: "org", status: "stopped", error: null, runsOn: { id: "us1", name: "box-us-1", online: true } },
		{ ...APP, id: "hap_kiosk", name: "kiosk", title: "Kiosk", subdomain: "kiosk", url: null, access: "link", persistence: "reset_daily", status: "deploying", error: null },
	]);
	const YAML = `schema: yard/app@1
title: Tide
kind: bun
source:
  repo: shed
  ref: main
ports:
  - name: web
    port: 3000
  - name: socket
    port: 3001
    protocol: ws
    visibility: team
    forward:
      - path: /live
        app: tide
volumes:
  - name: saves
    path: /data/saves
`;
	const CONFIG: HostedAppConfig = {
		online: true,
		yaml: YAML,
		mtimeMs: t(-60),
		error: null,
		kind: "bun",
		source: { repo: "shed", ref: "main" },
		ports: [
			{ name: "web", port: 3000, protocol: "http", public: true, visibility: null, forward: [] },
			{ name: "socket", port: 3001, protocol: "ws", public: true, visibility: "team", forward: [{ path: "/live", app: "tide" }] },
		],
		volumes: [{ name: "saves", path: "/data/saves" }],
		seed: null,
	};
	const LINES: AppLogEntry[] = [
		{ seq: 1, t: t(-31), stream: "system", text: "Fetching shed@4f2c1a9" },
		{ seq: 2, t: t(-31), stream: "build", text: "bun install --frozen-lockfile" },
		{ seq: 3, t: t(-30), stream: "build", text: "312 packages installed [2.41s]" },
		{ seq: 4, t: t(-30), stream: "system", text: "Starting tide on box-eu-2 (saves: /data/saves)" },
		{ seq: 5, t: t(-30), stream: "run", text: "Listening on http://0.0.0.0:3000" },
		{ seq: 6, t: t(-12), stream: "run", text: "GET /api/tides?port=bergen 200 41ms" },
		{ seq: 7, t: t(-3), stream: "run", text: "warn: cache miss for station 4021, fetching" },
	];
	const DEPLOYS: AppDeployEntry[] = [
		{ id: "adp_3", kind: "restart", status: "live", runnerName: "box-eu-2", sourceSha: "4f2c1a9", error: null, startedBy: "Henrik", startedAt: at(-31), finishedAt: at(-30) },
		{ id: "adp_2", kind: "move", status: "live", runnerName: "box-eu-2", sourceSha: "4f2c1a9", error: null, startedBy: "Henrik", startedAt: at(-60 * 26), finishedAt: at(-60 * 26 + 2) },
		{ id: "adp_1", kind: "deploy", status: "failed", runnerName: "henrik-mbp", sourceSha: "e01b7d2", error: "Port 3000 never answered", startedBy: "Ana", startedAt: at(-60 * 50), finishedAt: at(-60 * 50 + 3) },
	];
	const META = [
		{ path: ".yard/deploys/adp_3.json", dir: false, size: 412, mtimeMs: t(-30) },
		{ path: ".yard/deploys/adp_2.json", dir: false, size: 398, mtimeMs: t(-60 * 26) },
	];
	const logs = $derived({ view: "app" as const, lines: LINES, deploys: DEPLOYS, online: true, loading: false, error: null, follow: true, query: "" });
</script>

{#if kind === "AppsPhone"}
	<!-- The Apps page on a phone (A73): rows, and the picked app's panel in a bottom sheet with "Open page". -->
	<div style="width: 100%; max-width: 390px; height: 844px; position: relative; overflow: hidden; display: flex; flex-direction: column">
		<PageShell title="Apps">
			<AppsList apps={LIST} selected={sheet ? APP.id : null} showProject href={(a) => `#${a.id}`} compact onselect={noop} />
		</PageShell>
		{#if sheet}
			<BottomSheet label={APP.title} title={APP.title} onclose={noop} inline autofocus={false} class="apps-sheet">
				<AppPanel app={APP} view="app" lines={LINES} deploys={DEPLOYS} online follow query="" href="#" sheet onview={noop} onfollow={noop} onquery={noop} ondownload={noop} onrestart={noop} onwake={noop} onstop={noop} onredeploy={noop} onmove={noop} onclose={noop} />
			</BottomSheet>
		{/if}
	</div>
{:else}
<div style={phone ? "width: 100%; max-width: 390px; height: 844px; display: flex; flex-direction: column" : "width: 100%; height: 760px; display: flex; flex-direction: column"}>
	<AppPage
		app={APP}
		tab={tab as AppTab}
		backHref="#"
		{phone}
		deploys={DEPLOYS}
		{logs}
		config={CONFIG}
		draft={state === "edited" ? YAML.replace("port: 3000", "port: 3030") : YAML}
		dirty={state === "edited"}
		seedFiles={[]}
		metaFiles={META}
		ontab={noop}
		onrestart={noop}
		onwake={noop}
		onstop={noop}
		onredeploy={noop}
		onmove={noop}
		canMove
		deploying={state === "deploying"}
		onview={noop}
		onfollow={noop}
		onquery={noop}
		ondownload={noop}
		ondraft={noop}
		onsave={noop}
		onrevert={noop}
	/>
</div>
{/if}
