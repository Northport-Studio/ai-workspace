<script lang="ts">
	/*
	 * One settings section: its component; or, for a topic both a person and the org have settings for (GitHub,
	 * Features …), the two parts under "For you" and "For everyone in <org>"; or, for a section only admins may open,
	 * why it is disabled; or, for one that lives on another page (Mods), the way there. Stateless.
	 */
	import type { Snippet } from "svelte";
	import { Alert, Button, Icon, SettingsHeading } from "@yard/shared/ui";
	import type { SettingsScreen } from "./settings-page.svelte.ts";

	interface Props {
		screen: SettingsScreen;
		orgName: string;
		/** A section the route draws itself (the project's Danger zone). */
		drawn?: Snippet<[SettingsScreen]>;
	}

	let { screen, orgName, drawn }: Props = $props();
	const section = $derived(screen.section);
</script>

{#snippet only(label: string, text: string, disabled: boolean)}
	<section class="p-setgroup">
		<div class="p-setgroup-head"><h2>{section.title}</h2><span class="p-c3">{section.description}</span></div>
		<div class="p-setgroup-body">
			<div class={["p-setting", disabled && "is-disabled"]}>
				<div class="p-setting-text">
					<span class="p-setting-label">{label} {#if disabled}<Icon name="lock" size="sm" />{/if}</span>
					<div class="p-setting-desc">{text}</div>
				</div>
				{#if screen.classic}
					<div class="p-setting-ctl"><Button size="sm" href={screen.classic} icon="puzzle">Open Mods</Button></div>
				{/if}
			</div>
		</div>
	</section>
{/snippet}

<div class="section" data-settings-section={`${section.level}:${section.id}`}>
	{#if screen.reason}
		{@render only(section.title, `${screen.reason}.`, true)}
	{:else if screen.failed}
		<Alert tone="danger" title="This section did not load">Reload the page to try again.</Alert>
	{:else if screen.parts.length}
		{#each screen.parts as part (part.whose)}
			{#if part.whose === "section"}
				<part.component {...part.props} />
			{:else}
				<section class="part" data-settings-part={part.whose} aria-labelledby="settings-part-{section.id}-{part.whose}">
					<SettingsHeading first id="settings-part-{section.id}-{part.whose}" title={part.whose === "you" ? "For you" : `For everyone in ${orgName}`} description={part.note} />
					<part.component {...part.props} />
				</section>
			{/if}
		{/each}
	{:else if screen.classic}
		{@render only("On the Mods page", "Mods are switched on and off, for everyone or just for you, on their own page.", false)}
	{:else}
		{@render drawn?.(screen)}
	{/if}
</div>

<style>
	.section {
		display: contents;
	}
	.part {
		display: flex;
		flex-direction: column;
		gap: var(--s4);
		min-width: 0;
	}
	.part + .part {
		margin-top: var(--s4);
		padding-top: var(--s5);
		border-top: 1px solid var(--line);
	}
</style>
