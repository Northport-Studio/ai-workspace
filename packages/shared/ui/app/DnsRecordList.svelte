<script lang="ts" module>
	export interface DnsRecordItem {
		type: "TXT" | "A" | "CNAME";
		/** The full name, e.g. `_yard-verify.apps.example.com`. */
		name: string;
		/** What it says; null: this server's own address (an A/AAAA record, or a CNAME to it). */
		value: string | null;
		/** Why it is there, in a few words. */
		purpose: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		records: DnsRecordItem[];
		/** Copies a name or a value; the page says whether it worked. */
		oncopy?: (text: string) => void;
	}

	let { records, oncopy }: Props = $props();
</script>

<!-- The DNS records to create at the domain's provider, each name and value one click to copy. -->
<ul class="m-0 flex list-none flex-col gap-2 p-0" data-dns-records>
	{#each records as record (`${record.type}:${record.name}`)}
		<li class="flex min-w-0 flex-col gap-1.5 rounded-(--r-3) border border-line bg-bg px-3 py-2.5" data-dns-record={record.type}>
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				<Tag>{record.type === "A" ? "A / AAAA or CNAME" : record.type}</Tag>
				<span class="min-w-0 flex-1 break-all font-mono text-(length:--text-sm)/(--lh) text-fg">{record.name}</span>
				{#if oncopy}<Button variant="ghost" size="sm" onclick={() => oncopy?.(record.name)}>Copy name</Button>{/if}
			</div>
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				{#if record.value}
					<code class="min-w-0 flex-1 select-all break-all font-mono text-(length:--text-sm)/(--lh) text-fg">{record.value}</code>
					{#if oncopy}<Button variant="secondary" size="sm" onclick={() => oncopy?.(record.value!)}>Copy value</Button>{/if}
				{:else}
					<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">This server's public address</span>
				{/if}
			</div>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{record.purpose}</span>
		</li>
	{/each}
</ul>
