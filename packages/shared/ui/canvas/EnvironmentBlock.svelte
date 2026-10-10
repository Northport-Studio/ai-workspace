<script lang="ts">
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import EnvVarList, { type EnvVarItem } from "../monitors/EnvVarList.svelte";

	interface Props {
		name: string;
		/** The workspace's default environment. */
		isDefault?: boolean;
		vars?: EnvVarItem[];
		/** "Used by 2 flows". */
		detail?: string;
		loading?: boolean;
		missing?: boolean;
		canEdit?: boolean;
		onset?: (name: string, value: string | null, secret: boolean) => void;
		ondelete?: (name: string) => void;
	}

	let { name, isDefault = false, vars = [], detail, loading = false, missing = false, canEdit = false, onset, ondelete }: Props = $props();
</script>

<div class="flex h-full min-w-0 flex-col gap-2.5 overflow-hidden rounded-panel border border-line bg-surface p-3" data-environment-block data-missing={missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Environment</Tag>
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{missing ? "" : (detail ?? "")}</span>
		{#if missing}<Status label="Missing" tone="warn" />{:else if isDefault}<Status label="Default" tone="ok" icon="check" />{/if}
	</div>
	<span class="min-w-0 truncate text-body font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-small text-fg-muted">This environment was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-small text-fg-muted">Loading…</p>
	{:else}
		<div class="min-h-0 overflow-y-auto" data-scroll><EnvVarList {vars} label={name} editable={canEdit} compact {onset} {ondelete} /></div>
	{/if}
</div>
