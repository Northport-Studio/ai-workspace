<script lang="ts">
	import type { DeployStep, HostedApp, RunnerTile, UptimeDay } from "@yard/shared/contract";
	import AppsList from "#lib/apps/AppsList.svelte";
	import DeployPanel from "#lib/apps/DeployPanel.svelte";
	import RunnerTiles from "#lib/apps/RunnerTiles.svelte";

	let { kind = "AppsList", state = "mixed", step = "running", access = "link" }: { kind?: string; state?: string; step?: string; access?: string } = $props();

	const RUNNERS: RunnerTile[] = [
		{ id: "mbp", name: "henrik-mbp", where: "local", online: true, hosting: true, apps: 1, cpuPercent: 64, diskPercent: 40, lastSeenAt: null },
		{ id: "eu2", name: "box-eu-2", where: "remote", online: true, hosting: true, apps: 3, cpuPercent: 38, diskPercent: 52, lastSeenAt: null },
		{ id: "us1", name: "box-us-1", where: "remote", online: true, hosting: true, apps: 1, cpuPercent: 22, diskPercent: 91, lastSeenAt: null },
		{ id: "gpu", name: "gpu-box", where: "remote", online: false, hosting: true, apps: 1, cpuPercent: null, diskPercent: null, lastSeenAt: "2026-12-30T08:14:00Z" },
	];
	const days = (pattern: string): UptimeDay[] => [...pattern].map((c, i) => ({ day: `2026-12-${String(17 + i).padStart(2, "0")}`, percent: c === "u" ? 100 : c === "w" ? 96 : c === "d" ? 40 : null }));
	const app = (id: string, title: string, key: string, over: Partial<HostedApp>): HostedApp => ({
		id,
		projectId: key,
		projectKey: key,
		projectName: key,
		name: id,
		title,
		subdomain: id,
		url: `https://${id}.northport.run`,
		access: "link",
		persistence: "keep",
		stopAfterDays: null,
		runsOn: { id: "eu2", name: "box-eu-2", online: true },
		status: "live",
		error: null,
		uptime: { days: days("uuuuuuuuuuuwuu"), percent: 98.7 },
		updatedAt: "2026-12-30T10:00:00Z",
		...over,
	});
	const APPS: HostedApp[] = [
		app("shed", "shed demo", "SHED", { stopAfterDays: 7 }),
		app("fjord-preview", "portal preview", "FJB", { persistence: "reset_daily", uptime: { days: days("uuuuuuuuuuuuuu"), percent: 100 } }),
		app("harbor-stage", "cms staging", "HAR", { status: "crashing", runsOn: { id: "us1", name: "box-us-1", online: true }, uptime: { days: days("uuuuuuuuuuwddd"), percent: 61 } }),
		app("sandbox", "agent sandbox", "YARD", { status: "waiting", runsOn: { id: "gpu", name: "gpu-box", online: false }, uptime: { days: days("uuuuuuuuuuuunn"), percent: null } }),
		app("ferry-web", "ferry web build", "FERRY", { status: "stopped", persistence: "none", runsOn: { id: "mbp", name: "henrik-mbp", online: true }, uptime: { days: days("nnnunnnnnunnnn"), percent: null } }),
	];
	const counts = (id: string) => ({ crashing: APPS.filter((a) => a.runsOn?.id === id && a.status === "crashing").length, waiting: APPS.filter((a) => a.runsOn?.id === id && a.status === "waiting").length });

	const STEPS: Record<string, DeployStep[]> = {
		running: [
			{ id: "pull", label: "Pull the code to box-eu-2", state: "done", ms: 12_000, note: null },
			{ id: "volume", label: "Set up storage for saves", state: "done", ms: 2000, note: null },
			{ id: "start", label: "Start and wait for health check", state: "running", ms: 34_000, note: null },
			{ id: "address", label: "Point remap.northport.run at it", state: "pending", ms: null, note: null },
			{ id: "post", label: "Post the link", state: "pending", ms: null, note: null },
		],
		done: [
			{ id: "pull", label: "Pull the code to box-eu-2", state: "done", ms: 12_000, note: null },
			{ id: "volume", label: "Set up storage for saves", state: "done", ms: 2000, note: null },
			{ id: "start", label: "Start and wait for health check", state: "done", ms: 41_000, note: null },
			{ id: "address", label: "Point remap.northport.run at it", state: "done", ms: 900, note: null },
			{ id: "post", label: "Post the link", state: "done", ms: 300, note: null },
		],
		failed: [
			{ id: "pull", label: "Pull the code to box-us-1", state: "done", ms: 9000, note: null },
			{ id: "volume", label: "Set up storage for saves", state: "failed", ms: 400, note: "box-us-1 is out of disk" },
			{ id: "start", label: "Start and wait for health check", state: "pending", ms: null, note: null },
		],
	};
	const steps = $derived(step === "none" ? [] : (STEPS[step] ?? []));
	const result = $derived(step === "done" ? app("remap", "remap", "SHED", {}) : null);
	const noop = () => {};
</script>

<div class="frame">
	{#if kind === "RunnerTiles"}
		<RunnerTiles runners={RUNNERS} selected={state === "picked" ? "eu2" : null} {counts} onpick={noop} onwake={noop} />
	{:else if kind === "DeployPanel"}
		<div class="panel">
			<DeployPanel
				app={null}
				projectName="Shed"
				domain="northport.run"
				runners={RUNNERS}
				title="remap"
				runsOn="eu2"
				subdomain={state === "taken" ? "shed" : "remap"}
				access={access as "link" | "org" | "password"}
				password=""
				persistence="keep"
				stopAfter={true}
				stopAfterDays={7}
				availability={state === "taken" ? { subdomain: "shed", available: false, reason: "taken", address: "shed.northport.run" } : { subdomain: "remap", available: true, reason: null, address: "remap.northport.run" }}
				checking={false}
				address={state === "taken" ? "shed.northport.run" : "remap.northport.run"}
				busy={step === "running"}
				ready={state !== "taken" && step !== "running"}
				blocker={state === "taken" ? "That address is taken" : null}
				{steps}
				{result}
				error={step === "failed" ? "box-us-1 is out of disk" : null}
				ontitle={noop}
				onrunner={noop}
				onsubdomain={noop}
				onaccess={noop}
				onpassword={noop}
				onpersistence={noop}
				onstopafter={noop}
				onsubmit={noop}
				onclose={noop}
			/>
		</div>
	{:else}
		<AppsList apps={state === "empty" ? [] : APPS} selected="shed" loading={state === "loading"} onselect={noop} onredeploy={noop} onstop={noop} ondeploy={noop} />
	{/if}
</div>

<style>
	.frame {
		width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.panel {
		display: grid;
		width: 372px;
		height: 860px;
	}
</style>
