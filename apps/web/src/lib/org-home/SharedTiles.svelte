<script lang="ts">
	/* "Shared across the org" (plan O3): the Inbox, agents, machines, integrations and people every project can use. Stateless. */
	import type { OrgHome } from "@yard/shared/contract";
	import { Icon } from "@yard/shared/ui";

	interface Props {
		org: string;
		shared: NonNullable<OrgHome["shared"]>;
	}

	let { org, shared }: Props = $props();
</script>

<section class="p-card" aria-label="Shared across the org">
	<div class="p-card-head"><Icon name="building-2" class="p-i" />Shared across the org<span class="p-c3">every project can use these</span></div>
	<div class="p-orgshared tiles">
		<a class="p-objtile" href={`/${org}/inbox`}><span class="p-kind k-notify"><Icon name="inbox" class="p-i" /></span><span class="p-objtile-main"><span>Inbox <span class="p-num">{shared.inbox} new</span></span><span>Over every project</span></span></a>
		<a class="p-objtile" href={`/${org}/settings/models`}><span class="p-kind k-agent"><Icon name="bot" class="p-i" /></span><span class="p-objtile-main"><span>Agents <span class="p-num">{shared.agents}</span></span><span>Models the org connected</span></span></a>
		<a class="p-objtile" href={`/${org}/settings/machines`}><span class="p-kind k-repo"><Icon name="server" class="p-i" /></span><span class="p-objtile-main"><span>Machines <span class="p-num">{shared.machines.online}/{shared.machines.total}</span></span><span>Online now</span></span></a>
		<a class="p-objtile" href={`/${org}/settings/integrations`}><span class="p-kind k-auto"><Icon name="plug" class="p-i" /></span><span class="p-objtile-main"><span>Integrations <span class="p-num">{shared.integrations}</span></span><span>Logins agents can use</span></span></a>
		<a class="p-objtile" href={`/${org}/settings/members`}><span class="p-kind k-people"><Icon name="users" class="p-i" /></span><span class="p-objtile-main"><span>People <span class="p-num">{shared.people}</span></span><span>Members and roles</span></span></a>
	</div>
</section>

<style>
	/* As many tiles a row as fit whole: a tile wraps to the next row instead of being cut at the card's edge. */
	.tiles {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 190px), 1fr));
	}
</style>
