<script lang="ts" module>
	const HUES = ["bg-avatar-1", "bg-avatar-2", "bg-avatar-3", "bg-avatar-4", "bg-avatar-5", "bg-avatar-6"];

	function hue(seed: string): number {
		let h = 0;
		for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
		return h % HUES.length;
	}

	/** Stable colour class for a person or org, derived from any id-like string (`bg-avatar-N`; callers read N off its end). */
	export function avatarColor(seed: string): string {
		return HUES[hue(seed)]!;
	}

	/** The same hue as `avatarColor`, as Pane's colour variable (`var(--avatar-N)`). */
	export function avatarVar(seed: string): string {
		return `var(--avatar-${hue(seed) + 1})`;
	}

	export function initials(name: string): string {
		// The design labels people with the first two letters of their name: Alex Kim is AL, Hannah Lee is HA.
		return name.trim().slice(0, 2).toUpperCase() || "?";
	}
</script>

<script lang="ts">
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

	/** An avatar too small for two letters shows one. */
	const text = $derived(letters === 1 || size < 30 ? (name.trim()[0] ?? "?").toUpperCase() : initials(name));
	// ui-state: the picture that did not load, so the initials show instead of a broken image.
	let broken = $state<string | null>(null);
	const picture = $derived(src && src !== broken ? src : null);
	const px = $derived(`${size}px`);
	/** Pane's avatar letters are about two fifths of its size (22px, 10px). */
	const letterPx = $derived(`${Math.max(8, Math.round(size * 0.42))}px`);
</script>

<!-- Pane's avatar (.p-avatar): a hue from the seed (`--c`), a circle for people and a rounded square for orgs. -->
{#if picture}
	<img
		{src}
		alt={name}
		title={name}
		onerror={() => (broken = src)}
		class={["p-avatar object-cover", square && "square", ring && "ring", klass]}
		style:width={px}
		style:height={px}
	/>
{:else}
	<span
		title={name}
		class={["p-avatar", square && "square", ring && "ring", klass]}
		style:--c={accent ? "var(--accent)" : avatarVar(seed ?? name)}
		style:color={accent ? "var(--on-accent)" : "var(--avatar-fg)"}
		style:width={px}
		style:height={px}
		style:font-size={letterPx}
	>
		{text}
	</span>
{/if}

<style>
	.square {
		border-radius: var(--r-3);
	}
	.ring {
		box-shadow: 0 0 0 2px var(--bg);
	}
</style>
