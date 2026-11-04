<script lang="ts">
	import { onMount } from "svelte";
	import { EmptyState, SettingsHeading, SettingRow, Skeleton } from "@yard/shared/ui";
	import { admin } from "#lib/admin/admin.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => void admin.loadAudit());
</script>

<SettingsHeading first title="Audit log" description="Every change made from this panel, by whom and from where. Secrets in what was sent are removed before it is stored." />
{#if !admin.audit}
	<Skeleton width={240} />
{:else if admin.audit.length === 0}
	<EmptyState title="Nothing yet">Changes made here are listed as they happen.</EmptyState>
{:else}
	<div class="flex flex-col gap-[6px]" data-admin-audit>
		{#each admin.audit as e (e.id)}
			<SettingRow variant="list" label="{e.action}{e.targetKind ? `, ${e.targetKind} ${e.targetId ?? ''}` : ''}" description="{e.actor?.name ?? 'Someone who left'}, {relativeTime(e.at)}{e.ip ? `, ${e.ip}` : ''}{e.payload ? `, ${JSON.stringify(e.payload)}` : ''}" />
		{/each}
	</div>
{/if}
