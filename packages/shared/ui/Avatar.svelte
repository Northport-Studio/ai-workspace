<script lang="ts" module>
	const HUES = ["bg-avatar-1", "bg-avatar-2", "bg-avatar-3", "bg-avatar-4", "bg-avatar-5", "bg-avatar-6"];

	/** Stable colour class for a person or org, derived from any id-like string. */
	export function avatarColor(seed: string): string {
		let h = 0;
		for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
		return HUES[h % HUES.length]!;
	}

	export function initials(name: string): string {
		const parts = name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return "?";
		if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
		return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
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
		class?: string;
	}

	let { name, seed, size = 26, square = false, accent = false, ring = false, letters = 2, class: klass = "" }: Props = $props();

	const text = $derived(letters === 1 ? (name.trim()[0] ?? "?").toUpperCase() : initials(name));
</script>

<span
	title={name}
	class={cx(
		"inline-grid flex-none place-items-center font-bold leading-none",
		accent ? "bg-accent text-white" : cx(avatarColor(seed ?? name), "text-on-light"),
		square ? "" : "rounded-full",
		ring && "border-2 border-header",
		klass,
	)}
	style="width:{size}px;height:{size}px;font-size:{Math.max(9, Math.round(size * 0.4))}px;{square ? `border-radius:${Math.round(size * 0.27)}px` : ''}"
>
	{text}
</span>
