<script lang="ts">
	/*
	 * The integrations of a person or an organization: one card per service Yard can use, grouped by what it is for,
	 * and the services still to come under each group.
	 */
	import { Banner, IntegrationCard, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { capabilityLabels, type IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	interface Props {
		integrations: IntegrationsState;
		description: string;
		/** Shown on each card when the caller may look but not change (an organization's member). */
		readOnlyText?: string;
	}

	let { integrations, description, readOnlyText }: Props = $props();

	// A link to one service (`#luma`, from a chat card) scrolls to its card once the list is there.
	let scrolled = false;
	$effect(() => {
		if (!integrations.loaded || scrolled) return;
		scrolled = true;
		const id = location.hash.slice(1);
		if (id) queueMicrotask(() => document.getElementById(id)?.scrollIntoView({ block: "center" }));
	});
</script>

<SettingsHeading first title="Integrations" {description} />
{#if integrations.error}
	<Banner tone="red">{integrations.error}</Banner>
{/if}
{#if !integrations.loaded}
	<Skeleton width={260} />
{:else}
	<div class="flex flex-col gap-[22px]" data-integrations>
		{#each integrations.groups as group (group.category)}
			<section class="flex flex-col gap-[10px]" data-integration-group={group.category}>
				<h3 class="m-0 text-[12px] font-semibold tracking-[0.04em] text-fg-3 uppercase">{group.title}</h3>
				{#each group.entries as { info, state } (info.id)}
					<IntegrationCard
						id={info.id}
						name={info.name}
						description={info.description}
						capabilities={capabilityLabels(info)}
						docsUrl={info.docsUrl}
						connected={!!state?.connected}
						hint={state?.hint}
						connectedLabel={state?.connectedAt ? relativeTime(state.connectedAt) : null}
						unreadable={!!state?.unreadable}
						draft={integrations.drafts[info.id] ?? ""}
						keyUrl={info.keyUrl}
						keyHint={info.keyHint}
						busy={integrations.busy === info.id}
						problem={integrations.problems[info.id] ?? null}
						warning={integrations.warnings[info.id] ?? null}
						editable={integrations.canEdit}
						{readOnlyText}
						oninput={(value) => (integrations.drafts = { ...integrations.drafts, [info.id]: value })}
						onconnect={() => void integrations.connect(info.id)}
						ondisconnect={() => void integrations.disconnect(info.id)}
					/>
				{/each}
				{#each group.soon as item (item.id)}
					<IntegrationCard id={item.id} name={item.name} description={item.description} capabilities={[]} soon />
				{/each}
			</section>
		{/each}
	</div>
	<p class="m-0 mt-[14px] text-[12px] leading-[1.5] text-fg-4">Keys are sealed on the server and used only by the API; agents and browsers never see them. Agents reach a connected service as its own tool server.</p>
{/if}
