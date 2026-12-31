<script lang="ts">
	/*
	 * Where the org's work runs (plan O3): each machine with its CPU, the projects that run on it, and which one new
	 * work goes to; offline ones say when they were last seen. With none, the way to connect one. Stateless.
	 */
	import { timeAgo } from "@yard/shared";
	import type { OrgHome } from "@yard/shared/contract";
	import { Button, Icon, MachineMeter } from "@yard/shared/ui";

	interface Props {
		org: string;
		machines: OrgHome["machines"];
		/** The person's own computer when it is online (it is not one of the org's, so `machines` leaves it out). */
		yours?: string | null;
		/** The org's projects, to say which run on each machine. */
		projects?: OrgHome["projects"];
		/** Where new work runs by default: the person's own computer, or a box. */
		runDefault?: OrgHome["runDefault"];
	}

	let { org, machines, yours = null, projects = [], runDefault }: Props = $props();

	function detail(m: OrgHome["machines"][number]): string {
		const on = projects.filter((p) => p.machine?.id === m.id).map((p) => p.name);
		const where = on.length > 3 ? `${on.slice(0, 2).join(", ")} and ${on.length - 2} more` : on.join(", ");
		const own = yours !== null && m.name === yours;
		const first = !m.online ? (m.lastSeenAt ? `Seen ${timeAgo(m.lastSeenAt)}` : "Never connected") : own ? (runDefault === "own_machine" ? "This computer · default for new work" : "This computer") : m.kind === "box" ? "Remote" : "Connected";
		return [first, where].filter(Boolean).join(" · ");
	}
	const cpu = (m: OrgHome["machines"][number]) => (m.online && typeof m.cpuPercent === "number" ? [{ label: "CPU", value: Math.round(m.cpuPercent), text: `${Math.round(m.cpuPercent)}%` }] : []);
</script>

<section class="p-card" aria-label="Machines">
	<div class="p-card-head">
		<Icon name="server" class="p-i" />Machines<span class="p-c3">where work runs</span>
		<span class="p-card-actions"><a class="p-btn ghost sm" href={`/${org}/settings/machines`}>Manage</a></span>
	</div>
	{#each machines as m (m.id)}
		<MachineMeter name={m.name} kind={m.kind === "box" ? "box" : "computer"} online={m.online} detail={detail(m)} gauges={cpu(m)} />
	{:else}
		<div class="empty" data-home-no-machine>
			{#if yours}
				<p class="p-c3 p-sm" data-home-own-machine>Your computer, <b>{yours}</b>, is online and runs your projects. Share a machine with the organization so teammates' projects can run too.</p>
				<Button size="sm" icon="server" href={`/${org}/settings/machines`}>Machines</Button>
			{:else}
				<p class="p-c3 p-sm">No machines yet. Connect a computer or a box to run agents and builds.</p>
				<Button size="sm" icon="server" href={`/${org}/settings/machines`}>Connect a machine</Button>
			{/if}
		</div>
	{/each}
</section>

<style>
	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--s2);
		padding: var(--s3) var(--s4);
	}
	.empty p {
		margin: 0;
	}
</style>
