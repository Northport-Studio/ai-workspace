<script lang="ts" module>
	const HUES = ["bg-avatar-1", "bg-avatar-2", "bg-avatar-3", "bg-avatar-4", "bg-avatar-5", "bg-avatar-6"];

	/** Stable colour class for a person or org, derived from any id-like string. */
	export function avatarColor(seed: string): string {
		let h = 0;
		for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
		return HUES[h % HUES.length]!;
	}

	export function initials(name: string): string {
		// The design labels people with the first two letters of their name: Alex Kim is AL, Hannah Lee is HA.
		return name.trim().slice(0, 2).toUpperCase() || "?";
	}
</script>

<script lang="ts">
	import { cx } from "./cx.ts";

	interface Props {
		name: string;
		/** Seed for the colour; defaults to the name. */
		seed?: string;
		size?: number;
		/** Rounded square (orgs, workspaces) instead of a circle (people). */
		square?: boolean;
		/** Accent fill instead of a derived hue. */
		accent?: boolean;
		/** Ring in the surrounding surface colour, for overlapping stacks. */
		ring?: boolean;
		letters?: 1 | 2;
		/** A picture (a workspace's logo) instead of the initials; they come back if it does not load. */
		src?: string | null;
		class?: string;
	}

	let { name, seed, size = 26, square = false, accent = false, ring = false, letters = 2, src = null, class: klass = "" }: Props = $props();

	/** Initials are never set below 14px: an avatar too small for two letters at that size shows one. */
	const text = $derived(letters === 1 || size < 30 ? (name.trim()[0] ?? "?").toUpperCase() : initials(name));
	/** The picture that did not load, so the initials show instead of a broken image. */
	let broken = $state<string | null>(null);
	const picture = $derived(src && src !== broken ? src : null);
</script>

{#if picture}
	<img
		{src}
		alt={name}
		title={name}
		onerror={() => (broken = src)}
		class={cx("inline-block flex-none bg-surface object-cover", square ? "" : "rounded-full", ring && "box-content border-2 border-bg", klass)}
		style="width:{size}px;height:{size}px;{square ? `border-radius:${Math.round(size * 0.27)}px` : ''}"
	/>
{:else}
<span
	title={name}
	class={cx(
		"inline-grid flex-none place-items-center font-bold leading-none",
		accent ? "bg-accent text-accent-contrast" : cx(avatarColor(seed ?? name), "text-avatar-fg"),
		square ? "" : "rounded-full",
		ring && "box-content border-2 border-bg",
		klass,
	)}
	style="width:{size}px;height:{size}px;font-size:{Math.max(14, Math.round(size * 0.4))}px;{square ? `border-radius:${Math.round(size * 0.27)}px` : ''}"
>
	{text}
</span>
{/if}
