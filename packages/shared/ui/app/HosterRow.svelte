<script lang="ts">
	import type { Snippet } from "svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		name: string;
		/** The domain it serves: `preview.example.com`. Null until it first connects. */
		domain: string | null;
		/** `TLS manual, v0.7.0, box-a`. */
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
<div class="flex flex-wrap items-center gap-4 rounded-panel border border-line bg-surface px-4 py-3.5" data-hoster={name} data-online={online}>
	<div class="flex min-w-[200px] flex-1 flex-col gap-1">
		<div class="flex items-center gap-2">
			<span class="min-w-0 truncate text-body font-semibold text-fg">{name}</span>
			<Tag>Hoster</Tag>
		</div>
		<span class="truncate text-small {domain ? 'font-mono text-fg' : 'text-fg-muted'}">{domain ? `*.${domain}` : "No domain yet: it has not connected"}</span>
		<span class="text-small text-fg-muted">{detail}{device === "unpinned" ? ", not pinned to a machine yet" : ""}</span>
	</div>
	<span class="flex flex-col items-end gap-0.5">
		<Status variant="plain" label={online ? "Online" : "Offline"} tone={online ? "ok" : "danger"} />
		{#if !online && lastSeen}<span class="whitespace-nowrap text-small text-fg-muted">Seen {lastSeen}</span>{/if}
	</span>
	{@render trailing?.()}
</div>
