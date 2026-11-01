<script lang="ts">
	/* Crew: which rule puts which agent on what, in this project (`changed`: differs from the workspace). */
	import { AgentLogo, Icon, Tag, ViewState } from "@yard/shared/ui";
	import type { CrewView } from "./project.svelte.ts";

	interface Props {
		crew: CrewView | null;
		error: string | null;
		offline?: boolean;
		onretry: () => void;
	}

	let { crew, error, onretry }: Props = $props();
	const state = $derived(error ? "error" : !crew ? "loading" : crew.rules.length === 0 ? "empty" : "ready");
</script>

<div class="flex min-w-0 flex-col gap-3 p-5 max-sm:p-4" data-project-crew>
	<ViewState viewState={state} size="sm" errorText={error ?? undefined} {onretry} emptyTitle="No rules yet" emptyText="The workspace's settings say which agents do what.">
		{#snippet children()}
			{#each crew?.rules ?? [] as rule (rule.id)}
				<section class="flex min-w-0 flex-col gap-2 rounded-panel border border-line bg-surface p-3" aria-label={rule.name} data-crew-rule={rule.id}>
					<header class="flex min-w-0 flex-wrap items-center gap-2">
						<h3 class="m-0 min-w-0 flex-1 truncate text-body font-bold text-fg">{rule.name}</h3>
						{#if rule.isDefault}<Tag>Default</Tag>{/if}
						{#if rule.changed}<span data-crew-changed><Tag>Changed for this project</Tag></span>{/if}
						<span class="text-small text-fg-muted">{rule.mode === "agent_picks" ? "Agent picks" : "In order"}</span>
					</header>
					{#if rule.instructions}<p class="m-0 text-small text-fg-muted">{rule.instructions}</p>{/if}
					<ol class="m-0 flex list-none flex-wrap items-center gap-2 p-0">
						{#each rule.agents as agent, index (agent.id)}
							<li class="flex items-center gap-1.5 rounded-control border border-line px-2 py-1 text-small" data-crew-agent={agent.name}>
								<span class="tabular-nums text-fg-muted">{index + 1}</span><AgentLogo provider={agent.provider} size={16} />{agent.name}
							</li>
						{:else}
							<li class="flex items-center gap-1.5 text-small text-fg-muted"><Icon name="warning" size={14} />No agent on this rule</li>
						{/each}
					</ol>
				</section>
			{/each}
		{/snippet}
	</ViewState>
</div>
