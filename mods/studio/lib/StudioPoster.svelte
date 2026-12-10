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
</script>

<div class={["relative overflow-hidden bg-gray-12", klass]} style:aspect-ratio={aspect} style:background={sky} data-studio-poster>
	{#if media === "image"}
		<img class="absolute inset-0 size-full object-cover" {src} alt="" loading="lazy" onerror={() => (failed = true)} />
	{:else if media === "video"}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video class="absolute inset-0 size-full object-cover" {src} muted preload="metadata" onerror={() => (failed = true)}></video>
	{:else}
		<svg class="absolute inset-x-0 bottom-0 h-1/2 w-full" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
			<path d="M0 26 L18 18 L32 24 L50 14 L66 22 L82 16 L100 24 L100 40 L0 40 Z" fill="hsl({hue} 35% 9%)" opacity="0.75" />
			<path d="M0 34 L22 28 L44 33 L64 27 L84 31 L100 28 L100 40 L0 40 Z" fill="hsl({hue} 30% 6%)" />
		</svg>
		<span class="absolute bottom-[22%] left-[69%] h-[14%] w-[3%] min-w-1 rounded-t-full bg-gray-12" aria-hidden="true"></span>
	{/if}
	{#if badge}<span class={["absolute left-1.5 top-1.5 rounded-control px-1.5 text-small font-semibold leading-5", badgeTone === "warn" ? "bg-warn-bg text-warn-text" : "bg-bg text-fg"]}>{badge}</span>{/if}
	{#if length}<span class="absolute bottom-1.5 right-1.5 rounded-control bg-black/70 px-1.5 text-small leading-5 text-white">{length}</span>{/if}
</div>
