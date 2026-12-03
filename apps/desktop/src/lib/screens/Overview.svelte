<script lang="ts">
	/**
	 * Overview: how this computer is doing at a glance. The status and its two actions on top, what needs the person
	 * (a problem, a request, an update) right under it, then the machine and the workspaces running here. Everything
	 * one sets up once lives in Settings.
	 */
	import { Banner, Button, Meter, PageHeader, Status } from "@yard/shared/ui";
	import type { DesktopState, RunMode } from "../types.ts";
	import ModeCard from "./ModeCard.svelte";
	import ProblemBanner from "./ProblemBanner.svelte";

	interface Props {
		desk: DesktopState;
		name: string;
		tested: { ok: boolean; lines: { ok: boolean; text: string }[] } | null;
		testing: boolean;
		onfix: (fix: string) => void;
		onpause: () => void;
		onresume: () => void;
		onopen: (path?: string) => void;
		oncontrol: () => void;
		onworkspaces: () => void;
		onupdate: () => void;
		onmode: (mode: RunMode) => void;
		onstart: () => void;
		onstop: () => void;
		ontest: () => void;
	}
	let { desk, name, tested, testing, onfix, onpause, onresume, onopen, oncontrol, onworkspaces, onupdate, onmode, onstart, onstop, ontest }: Props = $props();

	const r = $derived(desk.runner);
	const busy = $derived(!!desk.task?.running);
	const serviceBusy = $derived(desk.task?.kind === "service" && desk.task.running);
	const serviceFailed = $derived(desk.task?.kind === "service" && !desk.task.running && desk.task.ok === false ? desk.task : null);
	const serviceReason = $derived(serviceFailed ? ([...serviceFailed.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text : undefined);
	const engineProblem = $derived(desk.mode === "docker" && !!desk.problem && /^YRD-(DOCKER|WSL|VIRT)-/.test(desk.problem.code));
	const pending = $derived(desk.control?.pending.length ?? 0);
	const platform = $derived(desk.platform === "win32" ? "Windows" : desk.platform === "darwin" ? "macOS" : "Linux");
	const gb = (b: number | null | undefined) => (b == null ? "–" : `${Math.round(b / 1e9)} GB`);
	const since = (iso: string) => {
		const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
		return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
	};
	const ratio = (used: number | null | undefined, total: number | null | undefined) => (used != null && total ? used / total : null);
	const wsName = (id: string) => desk.workspaceNames?.[id] ?? id;
	const orgName = (id: string) => desk.account?.orgs.find((o) => o.id === id || o.slug === id)?.name ?? (id === "default" ? (desk.account?.orgs[0]?.name ?? "") : id);
	const status = $derived(!r ? { label: "Not running", tone: "neutral" as const } : r.control.paused ? { label: "Paused", tone: "warn" as const } : r.connected ? { label: `Online for ${since(r.since)}`, tone: "ok" as const } : { label: "Offline", tone: "danger" as const });
</script>

<section class="flex flex-col gap-6" data-screen="computer">
	<PageHeader title={name} description={`Your own runner · ${platform} · ${desk.mode === "direct" ? "without containers" : "with containers"} · Yard ${desk.version}`}>
		{#snippet action()}
			<span class="flex flex-wrap items-center gap-2">
				{#if r}
					{#if r.control.paused}<Button onclick={onresume}>Resume</Button>{:else}<Button variant="ghost" onclick={onpause}>Pause</Button>{/if}
					<Button variant="ghost" onclick={onstop} loading={serviceBusy} disabled={busy} data-runner-stop>Stop</Button>
					<Button variant="primary" onclick={() => onopen()}>Open Yard</Button>
				{:else}
					<Button variant="primary" onclick={onstart} loading={serviceBusy} disabled={busy} data-runner-start>{desk.serviceInstalled === false ? "Install and start runner" : "Start runner"}</Button>
					<Button onclick={() => onopen()}>Open Yard</Button>
				{/if}
			</span>
		{/snippet}
	</PageHeader>

	<!-- What needs the person, most pressing first; nothing when all is well. -->
	{#if serviceFailed || tested || desk.connecting || desk.problem || engineProblem || pending || r?.control.paused || desk.updates.available || desk.updates.notice}
		<div class="flex flex-col gap-3">
			{#if serviceFailed}
				<Banner tone="amber"><span data-service-failed>{serviceFailed.label === "Starting the runner" || serviceFailed.label === "Installing and starting the runner" ? "The runner did not start" : "The runner did not stop"}{serviceReason ? `: ${serviceReason.replace(/[.\s]+$/, "")}.` : "."} The Logs page shows what it said.</span></Banner>
			{/if}
			{#if desk.problem}<ProblemBanner problem={desk.problem} busy={busy} {onfix} />{/if}
			{#if engineProblem}<ModeCard mode={desk.mode} platform={desk.platform} task={desk.task} engineProblem {onmode} />{/if}
			{#if desk.connecting}
				<Banner tone="info">
					Confirm in your browser: check that it shows the code <strong class="font-mono">{desk.connecting.code}</strong> and pick the organizations.
					{#snippet action()}<Button size="sm" href={desk.connecting!.verifyUrl} external>Open the page again</Button>{/snippet}
				</Banner>
			{/if}
			{#if pending}
				<Banner tone="amber">
					{pending} request{pending === 1 ? "" : "s"} wait{pending === 1 ? "s" : ""} for you.
					{#snippet action()}<Button size="sm" variant="primary" onclick={oncontrol}>Review</Button>{/snippet}
				</Banner>
			{/if}
			{#if r?.control.paused}<Banner tone="amber">Paused: nothing new starts on this computer. Files stay readable in Yard.</Banner>{/if}
			{#if desk.updates.available}
				<Banner tone="info">
					Yard {desk.updates.available} is available. Automatic updates are off.
					{#snippet action()}<Button size="sm" variant="primary" onclick={onupdate}>Update now</Button>{/snippet}
				</Banner>
			{:else if desk.updates.notice}
				<Banner tone="info">Updated to {desk.updates.notice.to}.</Banner>
			{/if}
			{#if tested}
				<Banner tone={tested.ok ? "info" : "amber"}>
					<span class="flex flex-col gap-1" data-connection-test={tested.ok ? "ok" : "problem"}>
						{#each tested.lines as l, i (i)}<span>{l.ok ? "✓" : "✗"} {l.text}</span>{/each}
					</span>
				</Banner>
			{/if}
		</div>
	{/if}

	<section class="flex flex-col gap-3" data-stats>
		<div class="flex flex-wrap items-center gap-3">
			<h2 class="m-0 flex-1 text-body font-semibold">This computer</h2>
			<Status label={status.label} tone={status.tone} />
			<Button variant="ghost" size="sm" onclick={ontest} loading={testing} disabled={testing}>Test connection</Button>
		</div>
		<div class="grid grid-cols-1 gap-x-8 gap-y-3 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2">
			<div class="flex flex-col gap-1">
				<span class="text-small text-fg-muted">Agents working</span>
				<span class="text-body font-semibold tabular-nums">{r ? `${r.agents.working} of ${r.agents.limit}` : "–"}{r?.agents.queued ? ` · ${r.agents.queued} waiting` : ""}</span>
			</div>
			<div class="flex flex-col gap-1">
				<span class="text-small text-fg-muted">CPU · {r?.machine.cpus ?? "–"} cores</span>
				<Meter label="CPU" value={r?.machine.cpuPercent != null ? r.machine.cpuPercent / 100 : null} text={r?.machine.cpuPercent != null ? `${Math.round(r.machine.cpuPercent)}%` : "–"} stale={!r} />
			</div>
			<div class="flex flex-col gap-1">
				<span class="text-small text-fg-muted">Memory</span>
				<Meter label="Memory" value={ratio(r?.machine.memUsedBytes, r?.machine.memTotalBytes)} text={`${gb(r?.machine.memUsedBytes)} of ${gb(r?.machine.memTotalBytes)}`} stale={!r} />
			</div>
			<div class="flex flex-col gap-1">
				<span class="text-small text-fg-muted">Disk</span>
				<Meter label="Disk" value={ratio(r?.machine.diskUsedBytes, r?.machine.diskTotalBytes)} text={`${gb(r?.machine.diskUsedBytes)} of ${gb(r?.machine.diskTotalBytes)}`} stale={!r} />
			</div>
		</div>
	</section>

	<section class="flex flex-col gap-3" data-workspaces>
		<div class="flex items-center gap-3">
			<h2 class="m-0 flex-1 text-body font-semibold">Workspaces here</h2>
			<Button variant="ghost" size="sm" onclick={onworkspaces}>All workspaces</Button>
		</div>
		{#if r?.workspaces.length}
			<div class="rounded-xl border border-line bg-surface">
				{#each r.workspaces.slice(0, 5) as w, i (i)}
					<div class="flex items-center gap-3 px-4 py-2.5 {i ? 'border-t border-line' : ''}">
						<div class="min-w-0 flex-1">
							<p class="m-0 truncate font-semibold">{wsName(w.id)}</p>
							<p class="m-0 truncate text-small text-fg-muted">{orgName(w.org)}</p>
						</div>
						{#if r.control.paused}<Status label="Paused" tone="warn" />{:else if w.busy.includes("turn")}<Status label="Agent working" tone="ok" />{:else}<Status label="Idle" tone="neutral" />{/if}
					</div>
				{/each}
			</div>
		{:else}
			<p class="m-0 rounded-xl border border-dashed border-line px-4 py-4 text-small text-fg-muted">{r ? "No workspace runs here yet. Create one on the Workspaces page, or move one here from its settings in Yard." : "Start the runner to see the workspaces on this computer."}</p>
		{/if}
	</section>
</section>
