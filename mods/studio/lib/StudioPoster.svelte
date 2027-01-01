<script lang="ts">
	/*
	 * A thumbnail: the file itself when it is a picture or a video, else a tile tinted steadily by the id (a night sky
	 * over a ridge, with a light), and its length and a badge on top ("Old HUD", "Feature", "GIF").
	 */
	import { mediaOf, tintOf } from "@yard/web/lib/studio/studio.ts";

	interface Props {
		/** For the tint, and so the same thing always looks the same. */
		id: string;
		/** The file's URL (workspace file), when there is one. */
		src?: string | null;
		/** Its path, to tell a picture from a video. */
		file?: string | null;
		length?: string | null;
		/** At the top left: what it is, or what is wrong with it. */
		badge?: string | null;
		badgeTone?: "neutral" | "warn";
		/** Width / height; 16 / 9 when not given. */
		aspect?: number;
		class?: string;
	}

	let { id, src, file, length, badge, badgeTone = "neutral", aspect = 16 / 9, class: klass = "" }: Props = $props();

	let failed = $state(false); // ui-state: the file did not load, so the tinted tile shows instead
	const media = $derived(src && !failed ? mediaOf(file ?? src) : null);
	const hue = $derived(tintOf(id));
	// tokens-allow: a poster stands in for a picture (a lit night sky), it is not a surface
	const sky = $derived(`radial-gradient(circle at 70% 72%, hsl(${(hue + 30) % 360} 90% 62% / 0.55), transparent 22%), linear-gradient(to bottom, hsl(${hue} 45% 13%), hsl(${hue} 40% 30%))`);
	// tokens-allow: the ridge's two shades follow the poster's tint
	const ridge = $derived([`hsl(${hue} 35% 9%)`, `hsl(${hue} 30% 6%)`]);
</script>

<div class={["poster", klass]} style:aspect-ratio={aspect} style:background={sky} data-studio-poster>
	{#if media === "image"}
		<img class="poster-fill" {src} alt="" loading="lazy" onerror={() => (failed = true)} />
	{:else if media === "video"}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video class="poster-fill" {src} muted preload="metadata" onerror={() => (failed = true)}></video>
	{:else}
		<svg class="poster-ridge" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
			<path d="M0 26 L18 18 L32 24 L50 14 L66 22 L82 16 L100 24 L100 40 L0 40 Z" fill={ridge[0]} opacity="0.75" />
			<path d="M0 34 L22 28 L44 33 L64 27 L84 31 L100 28 L100 40 L0 40 Z" fill={ridge[1]} />
		</svg>
		<span class="poster-tower" aria-hidden="true"></span>
	{/if}
	{#if badge}<span class={["poster-badge", badgeTone === "warn" && "warn"]}>{badge}</span>{/if}
	{#if length}<span class="poster-length">{length}</span>{/if}
</div>

<style>
	.poster {
		position: relative;
		overflow: hidden;
		background-color: var(--media-bg);
	}
	.poster-fill {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.poster-ridge {
		position: absolute;
		right: 0;
		bottom: 0;
		left: 0;
		width: 100%;
		height: 50%;
	}
	.poster-tower {
		position: absolute;
		bottom: 22%;
		left: 69%;
		width: 3%;
		min-width: 4px;
		height: 14%;
		border-radius: 999px 999px 0 0;
		background: var(--media-deep);
	}
	.poster-badge,
	.poster-length {
		position: absolute;
		padding: 0 var(--s1);
		border-radius: var(--r-1);
		font-size: var(--text-xs);
		line-height: 18px;
	}
	.poster-badge {
		top: var(--s1);
		left: var(--s1);
		background: var(--raised);
		color: var(--text);
		font-weight: 600;
	}
	.poster-badge.warn {
		background: var(--warning-soft);
		color: var(--warning-text);
	}
	.poster-length {
		right: var(--s1);
		bottom: var(--s1);
		background: var(--scrim);
		color: var(--media-text);
		font-variant-numeric: tabular-nums;
	}
</style>
