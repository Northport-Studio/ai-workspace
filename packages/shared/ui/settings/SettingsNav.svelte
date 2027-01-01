<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One section link of the settings nav. */
	export interface SettingsNavLink {
		/** Stable key; also `data-settings-nav` on the link. */
		id: string;
		label: string;
		href: string;
		icon?: IconName;
		/** After the label: "6", "2 linked", "northport-studio". */
		count?: number | string;
		/** A problem in the section (a field with an error, a machine low on space): a dot with this as its title. */
		alert?: string;
		/** The dot's colour: red for an error (the default), amber for a warning. */
		alertTone?: "danger" | "warning";
	}

	/** A level of settings: You, Org, a project. */
	export interface SettingsNavGroup {
		id: string;
		/** "You", "Org", "Project". */
		label: string;
		/** After the label, quieter: "Ada", "Northport Studio". */
		sub?: string;
		items: SettingsNavLink[];
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import SearchField from "../inputs/SearchField.svelte";

	interface Props {
		groups: SettingsNavGroup[];
		/** The `id` of the section on screen. */
		current?: string;
		/** The "Find a setting" field: shown when `onquery` is given. */
		query?: string;
		onquery?: (value: string) => void;
		/** Enter in the find field: open the first match. */
		onfind?: (value: string) => void;
	}

	let { groups, current, query = "", onquery, onfind }: Props = $props();
</script>

<!-- Pane's settings sidebar (settings.html): a find field, then a labelled `.p-nav` per level (You, Org, Project). -->
<div class="flex min-w-0 flex-col" data-settings-navs>
	{#if onquery}
		<SearchField value={query} onchange={onquery} onsubmit={onfind} placeholder="Find a setting" class="mb-1.5" />
	{/if}
	{#each groups as group (group.id)}
		<div class="p-side-label" id="settings-nav-{group.id}">{group.label}{#if group.sub}<span class="p-c3">· {group.sub}</span>{/if}</div>
		<nav class="p-nav" aria-labelledby="settings-nav-{group.id}">
			{#each group.items as item (item.id)}
				{@const on = item.id === current}
				<a class={["p-nav-item", on && "is-current"]} href={item.href} aria-current={on ? "page" : undefined} data-settings-nav={item.id}>
					{#if item.icon}<Icon name={item.icon} size="md" />{/if}
					<span class="p-nav-label">{item.label}</span>
					{#if item.alert}<span class={["p-status p-ml-auto", item.alertTone ?? "danger"]} data-nav-alert={item.alertTone ?? "danger"} title={item.alert} role="img" aria-label={item.alert}></span>{:else if item.count !== undefined && item.count !== ""}<span class="p-nav-count">{item.count}</span>{/if}
				</a>
			{/each}
		</nav>
	{/each}
</div>
