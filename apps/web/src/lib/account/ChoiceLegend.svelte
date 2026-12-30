<script lang="ts">
	import { SettingsHeading } from "@yard/shared/ui";

	interface Props {
		title: string;
		description: string;
		/** In the account settings dialog: the heading of a settings group. Otherwise the smaller one of a form (the first steps). */
		settings?: boolean;
		first?: boolean;
	}

	let { title, description, settings = false, first = false }: Props = $props();
</script>

<!-- What a group of radio cards is about: the `legend` of its `fieldset`. -->
{#if settings}
	<legend class="p-0"><SettingsHeading {first} {title} {description} /></legend>
{:else}
	<legend class="p-0 pb-2"><span class="block text-(length:--text-md)/(--lh) font-semibold text-fg">{title}</span><span class="block text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</span></legend>
{/if}
