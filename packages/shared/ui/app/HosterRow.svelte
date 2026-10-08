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
<div class="flex flex-wrap items-center gap-[16px] rounded-panel border border-line bg-surface px-[17px] py-[15px]" data-hoster={name} data-online={online}>
	<StatusDot tone={online ? "green" : "red"} size={9} />
	<div class="flex min-w-[200px] flex-1 flex-col gap-[3px]">
		<div class="flex items-center gap-[8px]">
			<span class="min-w-0 truncate font-mono text-small font-semibold text-fg">{name}</span>
			<span class="flex-none whitespace-nowrap rounded-control bg-surface-hover px-[6px] py-[2px] font-mono text-small text-fg-muted">HOSTER</span>
		</div>
		<span class="truncate font-mono text-small text-fg-muted">{domain ? `*.${domain}` : "no domain yet: it has not connected"}</span>
		<span class="text-small text-fg-muted">{detail}{device === "unpinned" ? " · not pinned to a machine yet" : ""}</span>
	</div>
	<span class="flex flex-col items-end gap-[1px]">
		<span class={cx("font-mono text-small", online ? "text-ok-text" : "text-danger-text")}>{online ? "online" : "offline"}</span>
		{#if !online && lastSeen}<span class="whitespace-nowrap text-small text-fg-muted">seen {lastSeen}</span>{/if}
	</span>
	{@render trailing?.()}
</div>
