<script lang="ts">
	/*
	 * A mod's dependencies (`mod: <id>` needs), as the prototype's project mods panel puts them: "Needs" with each mod
	 * it builds on and whether it is on, "Needed by" with the mods that build on it, and that turning it off asks first.
	 */
	import type { ModLink } from "@yard/shared/contract";
	import { Status } from "@yard/shared/ui";
	import { nameList } from "./switch-ask.ts";

	interface Props {
		name: string;
		needs: ModLink[];
		neededBy: ModLink[];
		/** A mod's page. */
		href: (id: string) => string;
	}

	let { name, needs, neededBy, href }: Props = $props();
	const off = $derived(needs.filter((m) => !m.on));
	const dependents = $derived(neededBy.filter((m) => m.on));
</script>

<div class="flex flex-col gap-2 text-(length:--text-sm)/(--lh)" data-mod-deps>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1" data-mod-needs>
		<span class="w-20 flex-none font-semibold text-(--text-2)">Needs</span>
		{#if needs.length}
			{#each needs as m (m.id)}
				<span class="inline-flex items-center gap-1">
					<Status variant="icon" tone={m.on ? "ok" : "warn"} label={m.on ? "On" : m.missing ? "Not here" : "Off"} />
					{#if m.missing}<span>{m.name}</span>{:else}<a href={href(m.id)}>{m.name}</a>{/if}
				</span>
			{/each}
		{:else}
			<span class="text-(--text-2)">no other mod</span>
		{/if}
	</div>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-1" data-mod-needed-by>
		<span class="w-20 flex-none font-semibold text-(--text-2)">Needed by</span>
		{#if neededBy.length}
			{#each neededBy as m (m.id)}
				<span class="inline-flex items-center gap-1">
					<Status variant="icon" tone={m.on ? "ok" : "neutral"} label={m.on ? "On" : "Off"} />
					<a href={href(m.id)}>{m.name}</a>
				</span>
			{/each}
		{:else}
			<span class="text-(--text-2)">no mod here</span>
		{/if}
	</div>
	{#if off.length}
		<p class="m-0 text-(--text-2)">{nameList(off)} {off.length === 1 ? "is" : "are"} {off.some((m) => m.missing) ? "not on here" : "off"}, so what {name} uses from {off.length === 1 ? "it" : "them"} is hidden.</p>
	{/if}
	{#if dependents.length}
		<p class="m-0 text-(--text-2)">Turning {name} off asks first: {nameList(dependents)} {dependents.length === 1 ? "needs" : "need"} it.</p>
	{/if}
</div>
