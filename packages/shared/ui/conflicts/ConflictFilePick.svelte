<script lang="ts" module>
	export interface ConflictFileVersion {
		/** Who made it, or `Before` for the version both started from. */
		label: string;
		/** Where the browser loads it from. */
		url: string;
		/** e.g. `24 KB`. */
		size?: string;
	}
</script>

<script lang="ts">
	/*
	 * A picture (or another file that is not text) both sides changed. Pictures
	 * are shown side by side: Before, then the current and the incoming
	 * version. Other files are listed to download. Settled whole: one version
	 * stays, or both do (the incoming one under a second name).
	 */
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		kind: "image" | "binary";
		/** The file's name, shown on the cards. */
		name: string;
		/** The version both started from; null when it is not known. */
		base: ConflictFileVersion | null;
		ours: ConflictFileVersion;
		theirs: ConflictFileVersion;
		busy?: boolean;
		/** Viewers see the versions without the buttons. */
		canResolve?: boolean;
		onpick: (pick: "ours" | "theirs" | "both") => void;
	}

	let { kind, name, base, ours, theirs, busy = false, canResolve = true, onpick }: Props = $props();

	const cards = $derived([...(base ? [{ key: "base", tag: "BEFORE", version: base }] : []), { key: "ours", tag: "CURRENT", version: ours }, { key: "theirs", tag: "INCOMING", version: theirs }]);
</script>

<div class="flex flex-col gap-[14px]" data-conflict-file={kind}>
	<div class={cx("grid gap-[12px]", cards.length === 3 ? "grid-cols-1 min-[700px]:grid-cols-3" : "grid-cols-1 min-[700px]:grid-cols-2")}>
		{#each cards as card (card.key)}
			<figure class={cx("m-0 flex min-w-0 flex-col overflow-hidden rounded-[10px] border", card.key === "base" ? "border-line" : "border-line-2")} data-conflict-version={card.key}>
				<figcaption class="flex items-baseline gap-[8px] border-b border-line bg-surface-2 px-[10px] py-[7px]">
					<span class="font-mono text-[10px] font-semibold tracking-[.04em] text-fg-5">{card.tag}</span>
					<span class="min-w-0 flex-1 truncate text-[12px] text-fg-2">{card.version.label}</span>
					{#if card.version.size}<span class="flex-none font-mono text-[10.5px] text-fg-5">{card.version.size}</span>{/if}
				</figcaption>
				{#if kind === "image"}
					<div class="grid min-h-[160px] flex-1 place-items-center bg-paper-panel p-[10px]">
						<img src={card.version.url} alt="{card.tag.toLowerCase()} version of {name}" class={cx("max-h-[320px] max-w-full rounded-[4px] object-contain", card.key === "base" && "opacity-80")} />
					</div>
				{:else}
					<a href={card.version.url} download={name} class="flex items-center gap-[10px] px-[12px] py-[16px] text-[12.5px] text-fg-2 no-underline hover:bg-white/4">
						<Icon name="file" size={16} />
						<span class="min-w-0 flex-1 truncate">{name}</span>
						<span class="text-[11.5px] text-accent-link">Download</span>
					</a>
				{/if}
			</figure>
		{/each}
	</div>
	{#if canResolve}
		<div class="flex flex-wrap items-center gap-[8px]" role="group" aria-label="Settle the conflict">
			<Button size="sm" variant="outline" disabled={busy} onclick={() => onpick("ours")}>Keep current</Button>
			<Button size="sm" variant="outline" disabled={busy} onclick={() => onpick("theirs")}>Keep incoming</Button>
			<Button size="sm" variant="ghost" disabled={busy} onclick={() => onpick("both")}>Keep both</Button>
			<span class="text-[11.5px] text-fg-4">Keep both puts the incoming version beside the current one, under a second name.</span>
		</div>
	{/if}
</div>
