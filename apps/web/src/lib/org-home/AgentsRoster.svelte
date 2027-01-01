<script lang="ts">
	/*
	 * The org's agents on its home (plan O3): each connected model, what it is on now (the item, its machine and its
	 * project, Running) or Idle, and "+" to connect another. Stateless.
	 */
	import type { OrgHome } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Badge, Icon } from "@yard/shared/ui";

	interface Props {
		org: string;
		agents: OrgHome["agents"];
		/** A project key's dot class (`p-hueN` or `all`). */
		keyHue?: (key: string | null) => string;
	}

	let { org, agents, keyHue = () => "all" }: Props = $props();
	const connect = $derived(`/${org}/settings/models`);
</script>

<section class="p-card" aria-label="Agents">
	<div class="p-card-head">
		<Icon name="bot" class="p-i" />Agents<span class="p-c3">the models the org connected</span>
		<span class="p-card-actions"><a class="p-ib sm" href={connect} aria-label="Connect a model" title="Connect a model"><Icon name="plus" class="p-i" /></a></span>
	</div>
	{#if agents.length}
		<div class="p-list">
			{#each agents as a (a.id)}
				{@const mark = agentMarkFor(a.provider)}
				<div class="p-row tall" data-agent={a.name}>
					<AgentMark {...mark} title={mark.title} aria-hidden="true" />
					<div class="p-row-main">
						<span class="p-row-title">{a.name} <span class="p-acct">· {a.model}</span></span>
						{#if a.task}
							<span class="p-row-sub"><span class="p-ell">On <b class="p-medium">{a.task.ref}</b> {a.task.title}{a.task.machine ? ` · ${a.task.machine}` : ""}</span></span>
						{:else}
							<span class="p-row-sub">{mark.title}</span>
						{/if}
					</div>
					{#if a.task}
						<a class="p-proj" href={`/${org}/${a.task.projectKey}`} title={a.task.projectKey}><span class={["p-pdot", keyHue(a.task.projectKey)]} aria-hidden="true"></span>{a.task.projectKey}</a>
						<Badge tone="accent"><Icon name="loader-circle" class="p-i spin" />Running</Badge>
					{:else if a.task === null}
						<Badge>Idle</Badge>
					{/if}
				</div>
			{/each}
		</div>
	{:else}
		<p class="p-c3 p-sm empty">No agents yet. <a href={connect}>Connect a model</a></p>
	{/if}
</section>

<style>
	.empty {
		padding: var(--s3) var(--s4);
		margin: 0;
	}
	a.p-proj {
		color: inherit;
		text-decoration: none;
	}
	.p-row-sub {
		min-width: 0;
	}
</style>
