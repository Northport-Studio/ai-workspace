<script lang="ts">
	import Icon from "../Icon.svelte";
	import type { EditorMark } from "./EditorToolbar.svelte";
	import { toolbarMove } from "./keys.ts";

	interface Props {
		open: boolean;
		/** The selection's rect in the positioned parent's coordinates; the bar sits centred above it. */
		anchor?: { x: number; y: number; width: number; height?: number };
		marks: EditorMark[];
		/** The link at the selection: shown in the link field. */
		link?: string;
		onCommand: (id: string) => void;
		/** Given, the bar ends with a link button that opens a field (Mod+K). */
		onLink?: (href: string) => void;
		/** Esc: the host closes it and keeps the selection. */
		onClose?: () => void;
		label?: string;
	}

	let { open, anchor, marks, link, onCommand, onLink, onClose, label = "Format selection" }: Props = $props();

	let editing = $state(false); // ui-state: the link field is showing
	let bar = $state<HTMLElement>(); // ui-state: the bar, for roving focus

	function keydown(e: KeyboardEvent) {
		if (e.key === "Escape") {
			e.preventDefault();
			if (editing) editing = false;
			else onClose?.();
			return;
		}
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && onLink) {
			e.preventDefault();
			editing = true;
			return;
		}
		if (editing) return;
		const items = [...(bar?.querySelectorAll<HTMLElement>("button") ?? [])];
		const next = toolbarMove(e.key, items.indexOf(document.activeElement as HTMLElement), items.length);
		if (next < 0) return;
		e.preventDefault();
		items[next]?.focus();
	}
</script>

{#if open}
	<div
		class="p-floatbar"
		role="toolbar"
		aria-label={label}
		tabindex="-1"
		bind:this={bar}
		onkeydown={keydown}
		style:left={anchor ? `${anchor.x + anchor.width / 2}px` : undefined}
		style:top={anchor ? `${anchor.y - 40}px` : undefined}
		style:transform={anchor ? "translateX(-50%)" : undefined}
	>
		{#if editing && onLink}
			<span class="p-input sm" style:width="220px">
				<Icon name="link" size={14} class="p-i" />
				<!-- svelte-ignore a11y_autofocus -->
				<input
					autofocus
					value={link ?? ""}
					placeholder="Paste or type a link"
					aria-label="Link"
					onkeydown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							onLink(e.currentTarget.value.trim());
							editing = false;
						}
					}}
				/>
			</span>
		{:else}
			{#each marks as m, i (m.id)}
				{#if i > 0 && m.group !== marks[i - 1]?.group}<span class="p-vsep"></span>{/if}
				<button type="button" class="p-ib" aria-label={m.label} aria-pressed={m.active === undefined ? undefined : m.active} disabled={m.disabled} data-tip={m.shortcut ? `${m.label} (${m.shortcut})` : m.label} tabindex={i === 0 ? 0 : -1} onclick={() => onCommand(m.id)}>
					<Icon name={m.icon} size={15} class="p-i" />
				</button>
			{/each}
			{#if onLink}
				<span class="p-vsep"></span>
				<button type="button" class="p-ib" aria-label="Link" aria-pressed={!!link} tabindex="-1" onclick={() => (editing = true)}><Icon name="link" size={15} class="p-i" /></button>
			{/if}
		{/if}
	</div>
{/if}
