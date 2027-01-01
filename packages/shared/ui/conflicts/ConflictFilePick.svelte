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
	import Tag from "../Tag.svelte";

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

	const cards = $derived([...(base ? [{ key: "base", tag: "Before", version: base }] : []), { key: "ours", tag: "Yours", version: ours }, { key: "theirs", tag: "Theirs", version: theirs }]);
</script>

<div class="flex flex-col gap-3.5" data-conflict-file={kind}>
	<div class={cx("grid gap-3", cards.length === 3 ? "grid-cols-1 min-[700px]:grid-cols-3" : "grid-cols-1 min-[700px]:grid-cols-2")}>
		{#each cards as card (card.key)}
			<figure class={cx("m-0 flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border", "border-line")} data-conflict-version={card.key}>
				<figcaption class="flex items-center gap-2 border-b border-line bg-(--panel) px-3 py-2">
					<Tag>{card.tag}</Tag>
					<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-fg">{card.version.label}</span>
					{#if card.version.size}<span class="flex-none text-(length:--text-sm)/(--lh) tabular-nums text-(--text-2)">{card.version.size}</span>{/if}
				</figcaption>
				{#if kind === "image"}
					<div class="grid min-h-[160px] flex-1 place-items-center bg-(--panel) p-2.5">
						<img src={card.version.url} alt="{card.version.label}: {name}" class={cx("max-h-[320px] max-w-full rounded-(--r-2) object-contain")} />
					</div>
				{:else}
					<a href={card.version.url} download={name} class="flex min-h-11 items-center gap-2.5 px-3 py-3 text-(length:--text-md)/(--lh) text-fg no-underline hover:bg-(--hover)">
						<Icon name="file" size={16} />
						<span class="min-w-0 flex-1 truncate">{name}</span>
						<span class="flex items-center gap-1 text-(length:--text-sm)/(--lh) text-accent-text"><Icon name="download" size={16} />Download</span>
					</a>
				{/if}
			</figure>
		{/each}
	</div>
	{#if canResolve}
		<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Settle the conflict">
			<Button size="md" variant="secondary" disabled={busy} onclick={() => onpick("theirs")}>Keep theirs</Button>
			<Button size="md" variant="secondary" disabled={busy} onclick={() => onpick("ours")}>Keep yours</Button>
			<Button size="md" variant="ghost" disabled={busy} onclick={() => onpick("both")}>Keep both</Button>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Keep both puts their version beside yours, under a second name.</span>
		</div>
	{/if}
</div>
