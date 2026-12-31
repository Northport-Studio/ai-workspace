<script lang="ts">
	/*
	 * One project's card on the org home (plan O3): its dot, name, key and machine; its counts (items, docs,
	 * prototypes, automations, apps, repos); a foot that says what needs saying (setting up, running, needs you,
	 * failing tests, its cycle, apps live, updated). Drag it to reorder; drop files from the computer on it to add them
	 * to the project; its menu archives it. Stateless: the grid tracks the drag, the page uploads.
	 */
	import type { OrgHomeProject } from "@yard/shared/contract";
	import { Icon, IconButton, Menu, MenuItem } from "@yard/shared/ui";
	import { projectFoot, projectStats } from "./org-home.ts";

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
		/** Files dropped on it are being added. */
		uploading?: boolean;
		ondragstart: () => void;
		ondragend: () => void;
		ondragover: () => void;
		ondrop: () => void;
		onarchive: () => void;
		onduplicate: () => void;
		/** Files from the computer were dropped on it; unset where nothing may be added (a guest). */
		ondropfiles?: (files: File[]) => void;
	}

	let { project: p, href, hueClass, draggable, dragging, over, canArchive, archiving = false, uploading = false, ondragstart, ondragend, ondragover, ondrop, onarchive, onduplicate, ondropfiles }: Props = $props();

	let menuAt = $state<HTMLElement | null>(null); // ui-state: the card's menu is open from this button
	let filesOver = $state(false); // ui-state: files from the computer are held over the card
	const f = $derived(projectFoot(p));
	const stats = $derived(projectStats(p));
	const carriesFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
</script>

<div
	class={["card", over && !dragging && "is-over", dragging && "is-dragging", filesOver && "is-over"]}
	role="listitem"
	{draggable}
	data-project={p.key ?? p.slug}
	data-drop={ondropfiles ? p.name : undefined}
	ondragstart={(e) => {
		ondragstart();
		e.dataTransfer?.setData("text/plain", p.name);
	}}
	{ondragend}
	ondragover={(e) => {
		if (carriesFiles(e)) {
			if (!ondropfiles) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
			filesOver = true;
			return;
		}
		e.preventDefault();
		ondragover();
	}}
	ondragleave={() => (filesOver = false)}
	ondrop={(e) => {
		e.preventDefault();
		e.stopPropagation();
		filesOver = false;
		if (carriesFiles(e)) {
			const files = [...(e.dataTransfer?.files ?? [])];
			if (files.length) ondropfiles?.(files);
			return;
		}
		ondrop();
	}}
>
	<a class={["p-projcard", over && !dragging && "is-hover"]} {href} draggable="false" aria-busy={uploading || undefined}>
		<span class="p-projcard-head">
			<span class={["p-pdot", hueClass]} aria-hidden="true"></span><b>{p.name}</b>
			{#if p.key}<span class="p-scope-key">{p.key}</span>{/if}
			{#if p.machine}<span class="p-projcard-where where" title={`${p.machine.name} · ${p.machine.online ? "online" : "offline"}`}><Icon name="server" class="p-i" /><span class="where-name">{p.machine.name}</span></span>{/if}
		</span>
		<span class="p-projcard-stats">
			{#each stats as s (s.id)}
				<span class={[s.value === null && "none"]} title={`${s.label}: ${s.value ?? "none"}`}><Icon name={s.icon} class="p-i" /><span class="stat-label">{s.label}</span><b>{s.value ?? "none"}</b></span>
			{/each}
		</span>
		<span class="p-projcard-foot">
			{#if uploading}
				<Icon name="loader-circle" size="sm" class="p-i sm p-t-info spin" /><span class="p-ell">Adding files…</span>
			{:else}
				<Icon name={f.icon} size="sm" class={`p-i sm ${f.tone}${f.spin ? " spin" : ""}`} /><span class="p-ell">{f.text}</span>
			{/if}
		</span>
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
	/* A count's label gives way to its number: "Runs to… 1", never "Runs today1" over the number. */
	.stat-label {
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.card :global(.p-projcard-stats b) {
		flex: none;
		padding-left: 4px;
	}
	@container (max-width: 230px) {
		.where-name {
			display: none;
		}
	}
	/* Too narrow for two counts a row: one a row. */
	@container (max-width: 170px) {
		.card :global(.p-projcard-stats) {
			grid-template-columns: minmax(0, 1fr);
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
