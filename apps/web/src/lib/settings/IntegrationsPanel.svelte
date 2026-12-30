<script lang="ts">
	/* The integrations of a person or an organization: one card per service Yard can use, and what is still to come. */
	import { Banner, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import IntegrationRow from "./IntegrationRow.svelte";
	import type { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		integrations: IntegrationsState;
		description: string;
		/** Shown on each card when the caller may look but not change (an organization's member). */
		readOnlyText?: string;
	}

	let { integrations, description, readOnlyText }: Props = $props();
</script>

<SettingsHeading first title="Integrations" {description} />
{#if integrations.error}
	<Banner tone="red">{integrations.error}</Banner>
{/if}
{#if !integrations.loaded}
	<Skeleton width={260} />
{:else}
	<div class="flex flex-col gap-[10px]" data-integrations>
		{#each integrations.entries as { info, state } (info.id)}
			<IntegrationRow
				name={info.name}
				description={info.description}
				uses={info.uses}
				connected={!!state?.connected}
				hint={state?.hint}
				connectedLabel={state?.connectedAt ? relativeTime(state.connectedAt) : null}
				unreadable={!!state?.unreadable}
				draft={integrations.drafts[info.id] ?? ""}
				keyUrl={info.keyUrl}
				keyHint={info.keyHint}
				busy={integrations.busy === info.id}
				problem={integrations.problems[info.id] ?? null}
				editable={integrations.canEdit}
				{readOnlyText}
				oninput={(value) => (integrations.drafts = { ...integrations.drafts, [info.id]: value })}
				onconnect={() => void integrations.connect(info.id)}
				ondisconnect={() => void integrations.disconnect(info.id)}
			/>
		{/each}
	</div>
	<p class="m-0 mt-[14px] text-(length:--text-sm)/(--lh) text-(--text-2)">More services, MCP servers, plugins and skills are planned. Keys are sealed on the server and used only by the API; agents and browsers never see them.</p>
{/if}
