<script lang="ts">
	/* Where the org's work runs (plan O3): each machine, online or when it was last seen. With none, the way to connect one. Stateless. */
	import { timeAgo } from "@yard/shared";
	import type { OrgHome } from "@yard/shared/contract";
	import { Button, Icon } from "@yard/shared/ui";
	import { MACHINE_ICON } from "./org-home.ts";

	interface Props {
		org: string;
		machines: OrgHome["machines"];
	}

	let { org, machines }: Props = $props();
</script>

<section class="p-card" aria-label="Machines">
	<div class="p-card-head"><Icon name="server" class="p-i" />Machines<span class="p-c3">where work runs</span></div>
	{#each machines as m (m.id)}
		<div class={["p-machine p-machine-3", !m.online && "is-off"]}>
			<Icon name={MACHINE_ICON[m.kind]} class="p-i" />
			<div class="p-machine-name">
				<span>{m.name}{#if !m.online}&nbsp;<span class="p-badge">Offline</span>{/if}</span>
				<span>{m.online ? "Connected" : m.lastSeenAt ? `Seen ${timeAgo(m.lastSeenAt)}` : "Never connected"}</span>
			</div>
		</div>
	{:else}
		<div class="empty" data-home-no-machine>
			<p class="p-c3 p-sm">No machines yet. Connect a computer or a box to run agents and builds.</p>
			<Button size="sm" icon="server" href={`/${org}/settings/machines`}>Connect a machine</Button>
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
