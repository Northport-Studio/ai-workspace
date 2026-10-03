<script lang="ts">
	import { onMount } from "svelte";
	import type { components } from "@yard/shared/client";
	import { EmptyState, HosterRow, SettingsHeading, Skeleton } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	type Row = components["schemas"]["Hoster"] & { org: { id: string; name: string } | null };
	let rows = $state.raw<Row[] | null>(null);
	onMount(async () => {
		rows = (await unwrap(api.GET("/v1/admin/hosters"))).hosters as Row[];
	});
</script>

<SettingsHeading first title="Hosters" description="Every hoster on this instance, and the domain each serves." />
{#if !rows}
	<Skeleton width={240} />
{:else if rows.length === 0}
	<EmptyState title="No hosters yet">Organizations register them on their Hosters page.</EmptyState>
{:else}
	<div class="flex flex-col gap-[10px]">
		{#each rows as h (h.id)}
			<HosterRow name={h.name} domain={h.domain} detail="{h.org ? h.org.name : 'official'}{h.version ? ` · v${h.version}` : ''}{h.hostname ? ` · ${h.hostname}` : ''}" online={h.online} lastSeen={h.lastSeenAt ? relativeTime(h.lastSeenAt) : undefined} device={h.device} />
		{/each}
	</div>
{/if}
