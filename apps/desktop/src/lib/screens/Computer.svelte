<script lang="ts">
	import { Banner, Button, Segmented, Status, TextField } from "@yard/shared/ui";
	import Isolation from "./Isolation.svelte";
	import ModeCard from "./ModeCard.svelte";
	import ProblemBanner from "./ProblemBanner.svelte";
	import { LEVELS } from "../levels.ts";
	import type { Connection, DesktopState, RunMode } from "../types.ts";

	interface Props {
		desk: DesktopState;
		name: string;
		onfix: (fix: string) => void;
		onpause: () => void;
		onresume: () => void;
		onlevel: (level: string) => void;
		onopen: (path?: string) => void;
		oncreate: (org: string, name: string) => void;
		oncontrol: () => void;
		onupdate: () => void;
		onmode: (mode: RunMode) => void;
		onstart: () => void;
		onisolation: (on: boolean) => void;
		onfolder: (path: string, allow: boolean, write: boolean) => void;
		onstop: () => void;
		ontest: () => void;
		/** The last "Test connection", or null. */
		tested: { ok: boolean; lines: { ok: boolean; text: string }[] } | null;
		testing: boolean;
		onaddorgs: () => void;
		onremoveorg: (local: string) => void;
	}
	let { desk, name, onfix, onpause, onresume, onlevel, onopen, oncreate, oncontrol, onupdate, onmode, onstart, onstop, ontest, tested, testing, onaddorgs, onremoveorg, onisolation, onfolder }: Props = $props();
	const busy = $derived(!!desk.task?.running);
	const serviceBusy = $derived(desk.task?.kind === "service" && desk.task.running);
	/** A Start or Stop that did not work, with what the runner said (its last lines), until the next task. */
	const serviceFailed = $derived(desk.task?.kind === "service" && !desk.task.running && desk.task.ok === false ? desk.task : null);
	const serviceReason = $derived(serviceFailed ? ([...serviceFailed.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text : undefined);
	/** "Your own runner" for the main runner; the organization's name for one it serves. */
	const who = (c: Connection) => (c.scope === "personal" ? "Just you" : (c.orgName ?? c.name));
	const whoNote = (c: Connection) => (c.scope === "personal" ? "Your workspaces, in every organization you are in" : `Everyone in ${c.orgName ?? "the organization"} can put workspaces here`);
	/** The container engine (or what Docker Desktop needs on Windows) is the problem: running without containers is offered next to it. */
	const engineProblem = $derived(desk.mode === "docker" && !!desk.problem && /^YRD-(DOCKER|WSL|VIRT)-/.test(desk.problem.code));

	const r = $derived(desk.runner);
	const gb = (b: number | null | undefined) => (b == null ? "–" : `${Math.round(b / 1e9)} GB`);
	const since = (iso: string) => {
		const m = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 60_000));
		return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
	};
	const orgName = (id: string) => desk.account?.orgs.find((o) => o.id === id || o.slug === id)?.name ?? (id === "default" ? (desk.account?.orgs[0]?.name ?? "") : id);
	let newName = $state("");
	let creating = $state(false);
	const pending = $derived(desk.control?.pending.length ?? 0);
</script>

<section class="flex flex-col gap-5" data-screen="computer">
	<header class="flex flex-wrap items-center gap-3">
		<div class="min-w-0 flex-1">
			<h1 class="m-0 text-h2 font-bold">{name}</h1>
			<p class="m-0 text-small text-fg-muted">Your own runner · {desk.platform === "win32" ? "Windows" : desk.platform === "darwin" ? "macOS" : "Linux"} · {desk.mode === "direct" ? "without containers" : "with containers"} · Yard {desk.version}</p>
		</div>
		<Button variant="ghost" onclick={ontest} loading={testing} disabled={testing}>Test connection</Button>
		{#if r}
			{#if r.control.paused}
				<Button onclick={onresume}>Resume</Button>
			{:else}
				<Button onclick={onpause}>Pause</Button>
			{/if}
			<Button onclick={onstop} loading={serviceBusy} disabled={busy} data-runner-stop>Stop runner</Button>
		{:else}
			<Button variant="primary" onclick={onstart} loading={serviceBusy} disabled={busy} data-runner-start>{desk.serviceInstalled === false ? "Install and start runner" : "Start runner"}</Button>
		{/if}
		<Button variant={r ? "primary" : "secondary"} onclick={() => onopen()}>Open Yard</Button>
	</header>

	{#if serviceFailed}
		<Banner tone="amber">
			<span data-service-failed>{serviceFailed.label === "Starting the runner" ? "The runner did not start" : "The runner did not stop"}{serviceReason ? `: ${serviceReason.replace(/[.\s]+$/, "")}.` : "."} The Logs page shows what it said.</span>
		</Banner>
	{/if}

	{#if tested}
		<Banner tone={tested.ok ? "info" : "amber"}>
			<span class="flex flex-col gap-1" data-connection-test={tested.ok ? "ok" : "problem"}>
				{#each tested.lines as l, i (i)}<span>{l.ok ? "✓" : "✗"} {l.text}</span>{/each}
			</span>
		</Banner>
	{/if}

	{#if desk.connecting}
		<Banner tone="info">
			Confirm in your browser: check that it shows the code <strong class="font-mono">{desk.connecting.code}</strong> and pick the organizations.
			{#snippet action()}<Button size="sm" href={desk.connecting!.verifyUrl} external>Open the page again</Button>{/snippet}
		</Banner>
	{/if}

	{#if desk.updates.notice}
		<Banner tone="info">Updated to {desk.updates.notice.to}.</Banner>
	{/if}

	{#if desk.updates.available}
		<Banner tone="info">
			Yard {desk.updates.available} is available. Automatic updates are off.
			{#snippet action()}<Button size="sm" variant="primary" onclick={onupdate}>Update now</Button>{/snippet}
		</Banner>
	{/if}

	{#if desk.problem}
		<ProblemBanner problem={desk.problem} busy={!!desk.task?.running} {onfix} />
	{/if}

	{#if engineProblem}
		<ModeCard mode={desk.mode} platform={desk.platform} task={desk.task} engineProblem {onmode} />
	{/if}

	{#if pending}
		<Banner tone="amber">
			{pending} request{pending === 1 ? "" : "s"} wait{pending === 1 ? "s" : ""} for you.
			{#snippet action()}<Button size="sm" variant="primary" onclick={oncontrol}>Review</Button>{/snippet}
		</Banner>
	{/if}

	{#if r?.control.paused}
		<Banner tone="amber">Paused: nothing new starts on this computer. Files stay readable in Yard.</Banner>
	{/if}

	<div class="grid grid-cols-2 gap-3 md:grid-cols-4" data-stats>
		<div class="rounded-xl border border-line bg-surface p-4">
			<p class="m-0 text-small text-fg-muted">Connection</p>
			<p class="m-0 text-h3 font-bold {r?.connected ? 'text-ok-text' : 'text-danger-text'}">{r ? (r.connected ? "Online" : "Offline") : "Not running"}</p>
			<p class="m-0 text-small text-fg-muted">{r ? `for ${since(r.since)}` : "Yard is not running in the background"}</p>
		</div>
		<div class="rounded-xl border border-line bg-surface p-4">
			<p class="m-0 text-small text-fg-muted">Agents working</p>
			<p class="m-0 text-h3 font-bold">{r ? `${r.agents.working} of ${r.agents.limit}` : "–"}</p>
			<p class="m-0 text-small text-fg-muted">{r?.agents.queued ? `${r.agents.queued} waiting` : "none waiting"}</p>
		</div>
		<div class="rounded-xl border border-line bg-surface p-4">
			<p class="m-0 text-small text-fg-muted">CPU · memory</p>
			<p class="m-0 text-h3 font-bold">{r?.machine.cpuPercent != null ? `${Math.round(r.machine.cpuPercent)}%` : "–"} · {gb(r?.machine.memUsedBytes)}</p>
			<p class="m-0 text-small text-fg-muted">of {r?.machine.cpus ?? "–"} CPUs · {gb(r?.machine.memTotalBytes)}</p>
		</div>
		<div class="rounded-xl border border-line bg-surface p-4">
			<p class="m-0 text-small text-fg-muted">Disk used</p>
			<p class="m-0 text-h3 font-bold">{gb(r?.machine.diskUsedBytes)}</p>
			<p class="m-0 text-small text-fg-muted">{r?.machine.diskTotalBytes != null && r.machine.diskUsedBytes != null ? `${gb(r.machine.diskTotalBytes - r.machine.diskUsedBytes)} free` : ""}</p>
		</div>
	</div>

	<section class="rounded-xl border border-line bg-surface" data-organizations>
		<div class="flex items-center gap-3 px-4 py-3">
			<div class="min-w-0 flex-1">
				<h2 class="m-0 text-body font-semibold">Who this computer runs for</h2>
				<p class="m-0 text-small text-fg-muted">Each one connected through your browser: no tokens.</p>
			</div>
			<!-- `connect --add` needs only an enrolled runner: one connected before the list existed can add more too. -->
			<Button size="sm" onclick={onaddorgs} disabled={busy} loading={desk.task?.kind === "orgs" && desk.task.running}>Add an organization</Button>
		</div>
		{#each desk.connections as c, i (i)}
			<div class="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2.5" data-connection={c.local}>
				<div class="min-w-0 flex-1">
					<p class="m-0 font-semibold">{who(c)}</p>
					<p class="m-0 text-small text-fg-muted">{whoNote(c)} · shown in Yard as {c.name}</p>
				</div>
				{#if r?.connected}<Status label="Serving" tone="ok" />{:else}<Status label="Not running" tone="neutral" />{/if}
				{#if c.local !== "default"}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onremoveorg(c.local)}>Remove</Button>{/if}
			</div>
		{:else}
			<p class="m-0 border-t border-line px-4 py-4 text-small text-fg-muted">Connected before this list existed: it serves the organizations it was set up for. Add more with the button.</p>
		{/each}
	</section>

	<section class="rounded-xl border border-line bg-surface" data-workspaces>
		<div class="flex items-center gap-3 px-4 py-3">
			<h2 class="m-0 flex-1 text-body font-semibold">Workspaces on this computer</h2>
			{#if !creating}<Button variant="ghost" size="sm" disabled={!r?.connected} onclick={() => (creating = true)}>New workspace</Button>{/if}
		</div>
		{#if creating}
			<form class="flex flex-wrap items-end gap-2 border-t border-line px-4 py-3" onsubmit={(e) => { e.preventDefault(); oncreate(desk.account?.orgs[0]?.slug ?? "", newName); creating = false; newName = ""; }}>
				<TextField label="Name" value={newName} oninput={(v: string) => (newName = v)} placeholder="Asset library" class="flex-1" />
				<Button type="submit" variant="primary" disabled={!newName.trim()}>Create and open</Button>
				<Button variant="ghost" onclick={() => (creating = false)}>Cancel</Button>
			</form>
		{/if}
		{#if r?.workspaces.length}
			<table class="w-full border-collapse text-small">
				<thead><tr class="text-left text-fg-muted"><th class="px-4 py-2 font-normal">Workspace</th><th class="px-4 py-2 font-normal">Organization</th><th class="px-4 py-2 font-normal">Now</th></tr></thead>
				<tbody>
					{#each r.workspaces as w, i (i)}
						<tr class="border-t border-line">
							<td class="px-4 py-2.5 font-mono">{w.id}</td>
							<td class="px-4 py-2.5">{orgName(w.org)}</td>
							<td class="px-4 py-2.5">
								{#if r.control.paused}<Status label="Paused by you" tone="warn" />
								{:else if w.busy.includes("turn")}<Status label="Agent working" tone="ok" />
								{:else}<Status label="Idle" tone="neutral" />{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{:else}
			<p class="m-0 border-t border-line px-4 py-4 text-small text-fg-muted">No workspace runs here yet. Create one, or move one here from its settings in Yard.</p>
		{/if}
	</section>

	{#if desk.control}
		<section class="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4" data-control-level={desk.control.level}>
			<div class="flex items-center gap-3">
				<h2 class="m-0 flex-1 text-body font-semibold">What Yard may do here</h2>
				<a class="text-small font-semibold text-accent-text underline" href="https://useyard.app/docs/install/desktop#control" target="_blank" rel="noreferrer">How this works</a>
			</div>
			<Segmented items={LEVELS.map((l) => ({ value: l.value, label: l.label }))} value={desk.control.level} onchange={onlevel} role="radio" />
			<p class="m-0 text-small text-fg-muted">{LEVELS.find((l) => l.value === desk.control!.level)?.note} Everything Yard asked this computer to do is under <strong>Activity</strong>, kept on this computer.</p>
		</section>
	{/if}

	{#if !engineProblem}
		<ModeCard mode={desk.mode} platform={desk.platform} task={desk.task} engineProblem={false} {onmode} />
	{/if}

	{#if desk.isolation}
		<Isolation isolation={desk.isolation} task={desk.task} {onisolation} {onfolder} />
	{/if}
</section>
