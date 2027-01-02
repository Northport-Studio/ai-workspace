<script lang="ts">
	/*
	 * The settings' own list: Find a setting, the sections by group, and on a project's settings the switch to another
	 * project. On a computer it is the shell's sidebar (`pageChrome`'s `side`), so it stays mounted and keeps its scroll
	 * while sections change; on a phone it is the settings' first screen. Stateless.
	 */
	import { Select, SettingsNav, type SelectOption, type SettingsNavGroup } from "@yard/shared/ui";

	interface Props {
		groups: SettingsNavGroup[];
		/** The nav id of the open section (`org:general`, `project:repos`). */
		current?: string;
		query: string;
		onquery: (value: string) => void;
		/** Enter in Find: open the first match. */
		onfind: () => void;
		/** Find has words and nothing answers them. */
		nothingFound?: boolean;
		/** The project these settings are about, and the others to switch to. */
		project?: { value: string; options: SelectOption[]; onchange: (key: string) => void } | null;
	}

	let { groups, current, query, onquery, onfind, nothingFound = false, project = null }: Props = $props();
</script>

<div class="side" data-settings-side>
	<SettingsNav {groups} {current} {query} {onquery} {onfind} />
	{#if nothingFound}<p class="p-c3 p-sm none" data-settings-none>No setting matches “{query}”.</p>{/if}
	{#if project && project.options.length > 1}
		<div class="project">
			<Select size="sm" label="Project settings for" value={project.value} options={project.options} onchange={project.onchange} full />
		</div>
	{/if}
</div>

<style>
	.side {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.none {
		margin: var(--s2) var(--s2) 0;
	}
	.project {
		margin-top: var(--s2);
		padding: 0 var(--s1);
	}
</style>
