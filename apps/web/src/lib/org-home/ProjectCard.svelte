<script lang="ts">
	/*
	 * One project's card on the org home (plan O3): its dot, name, key and machine; open items, docs and runs today;
	 * a foot that says what needs saying (setting up, running, needs you, updated). Drag it to reorder; its menu
	 * archives it. Stateless: the grid tracks the drag.
	 */
	import type { OrgHomeProject } from "@yard/shared/contract";
	import { Icon, IconButton, Menu, MenuItem } from "@yard/shared/ui";
	import { projectFoot } from "./org-home.ts";

	interface Props {
		project: OrgHomeProject;
		href: string;
		/** `p-hueN`, or `all` without a colour. */
		hueClass: string;
		draggable: boolean;
		dragging: boolean;
		over: boolean;
		/** It may be archived (an owner's, not a guest's). */
		canArchive: boolean;
		archiving?: boolean;
		ondragstart: () => void;
		ondragend: () => void;
		ondragover: () => void;
		ondrop: () => void;
		onarchive: () => void;
		onduplicate: () => void;
	}

	let { project: p, href, hueClass, draggable, dragging, over, canArchive, archiving = false, ondragstart, ondragend, ondragover, ondrop, onarchive, onduplicate }: Props = $props();

	let menuAt = $state<HTMLElement | null>(null); // ui-state: the card's menu is open from this button
	const f = $derived(projectFoot(p));
</script>

<div
	class={["card", over && !dragging && "is-over", dragging && "is-dragging"]}
	role="listitem"
	{draggable}
	data-project={p.key ?? p.slug}
	ondragstart={(e) => {
		ondragstart();
		e.dataTransfer?.setData("text/plain", p.name);
	}}
	{ondragend}
	ondragover={(e) => {
		e.preventDefault();
		ondragover();
	}}
	ondrop={(e) => {
		e.preventDefault();
		e.stopPropagation();
		ondrop();
	}}
>
	<a class={["p-projcard", over && !dragging && "is-hover"]} {href} draggable="false">
		<span class="p-projcard-head">
			<span class={["p-pdot", hueClass]} aria-hidden="true"></span><b>{p.name}</b>
			{#if p.key}<span class="p-scope-key">{p.key}</span>{/if}
			{#if p.machine}<span class="p-projcard-where where" title={`${p.machine.name} · ${p.machine.online ? "online" : "offline"}`}><Icon name="server" class="p-i" /><span class="where-name">{p.machine.name}</span></span>{/if}
		</span>
		<span class="p-projcard-stats">
			<span><Icon name="circle-dot" class="p-i" />Items<b>{p.counts.openItems}</b></span>
			<span><Icon name="file-text" class="p-i" />Docs<b>{p.counts.docs}</b></span>
			<span><Icon name="activity" class="p-i" />Runs today<b>{p.counts.runsToday}</b></span>
		</span>
		<span class="p-projcard-foot"><Icon name={f.icon} size="sm" class={`p-i sm ${f.tone}${f.spin ? " spin" : ""}`} /><span class="p-ell">{f.text}</span></span>
	</a>
	{#if canArchive}
		<span class="more">
			<IconButton label="More for {p.name}" size={22} haspopup="menu" expanded={!!menuAt} onclick={(e) => (menuAt = e.currentTarget as HTMLElement)}><Icon name="ellipsis" class="p-i" /></IconButton>
		</span>
		{#if menuAt}
			<Menu anchor={menuAt} label="{p.name} actions" placement="bottom-end" onclose={() => (menuAt = null)}>
				<MenuItem icon="copy" onselect={() => ((menuAt = null), onduplicate())}>Duplicate…</MenuItem>
				<MenuItem icon="archive" disabled={archiving} onselect={() => ((menuAt = null), onarchive())}>Archive</MenuItem>
			</Menu>
		{/if}
	{/if}
</div>

<style>
	.card {
		position: relative;
		display: flex;
		min-width: 0;
	}
	.card > :global(.p-projcard) {
		flex: 1;
		min-width: 0;
		container-type: inline-size;
	}
	/* The name comes first, then the key; the machine gives up its room before either, and drops to its icon when the
	   card is narrow. */
	.card :global(.p-projcard-head b) {
		flex: 0 1 auto;
		min-width: 0;
	}
	.where {
		flex: 0 100 auto;
		min-width: 12px;
		overflow: hidden;
	}
	.where-name {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	@container (max-width: 230px) {
		.where-name {
			display: none;
		}
	}
	.more {
		position: absolute;
		bottom: 6px;
		right: 6px;
		opacity: 0;
	}
	.card:hover .more,
	.card:focus-within .more {
		opacity: 1;
	}
	.is-dragging {
		opacity: 0.5;
	}
	.is-over {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
		border-radius: var(--r-3);
	}
	@media (hover: none) {
		.more {
			opacity: 1;
		}
	}
</style>
