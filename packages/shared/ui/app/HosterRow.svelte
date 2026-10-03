<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import StatusDot from "../StatusDot.svelte";

	interface Props {
		name: string;
		/** The domain it serves: `preview.example.com`. Null until it first connects. */
		domain: string | null;
		/** `tls manual · v0.7.0 · box-a`. */
		detail: string;
		online: boolean;
		lastSeen?: string;
		/** `unpinned` until a machine connects (and after Reset device). */
		device: "pinned" | "unpinned";
		trailing?: Snippet;
	}

	let { name, domain, detail, online, lastSeen, device, trailing }: Props = $props();
</script>

<!-- A hoster: the machine that serves previews under its domain. -->
<div class="flex flex-wrap items-center gap-[16px] rounded-[12px] border border-line bg-surface-2 px-[17px] py-[15px]" data-hoster={name} data-online={online}>
	<StatusDot tone={online ? "green" : "red"} size={9} />
	<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
		<div class="flex items-center gap-[8px]">
			<span class="min-w-0 truncate font-mono text-[13.5px] font-semibold text-fg">{name}</span>
			<span class="flex-none whitespace-nowrap rounded-[4px] bg-hover-2 px-[6px] py-[2px] font-mono text-[10px] text-fg-3">HOSTER</span>
		</div>
		<span class="truncate font-mono text-[12px] text-fg-3">{domain ? `*.${domain}` : "no domain yet: it has not connected"}</span>
		<span class="text-[12px] text-fg-4">{detail}{device === "unpinned" ? " · not pinned to a machine yet" : ""}</span>
	</div>
	<span class="flex flex-col items-end gap-[1px]">
		<span class={cx("font-mono text-[11.5px]", online ? "text-green" : "text-red")}>{online ? "online" : "offline"}</span>
		{#if !online && lastSeen}<span class="whitespace-nowrap text-[11px] text-fg-5">seen {lastSeen}</span>{/if}
	</span>
	{@render trailing?.()}
</div>
