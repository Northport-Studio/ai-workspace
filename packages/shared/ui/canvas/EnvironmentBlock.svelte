<script lang="ts">
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import ChangedFilesNotice from "../monitors/ChangedFilesNotice.svelte";
	import DraftFooter from "../monitors/DraftFooter.svelte";
	import EnvVarList, { type EnvVarItem } from "../monitors/EnvVarList.svelte";

	interface Props {
		name: string;
		/** The workspace's default environment. */
		isDefault?: boolean;
		vars?: EnvVarItem[];
		/** "Used by 2 flows". */
		detail?: string;
		/** A draft (not turned on): a dashed border, the word Draft, where it came from, and Ready or what it needs. */
		draft?: { summary: string; missing: number; busy?: boolean } | null;
		/** Linked files that changed since it was written. */
		changed?: number;
		onturnon?: () => void;
		ondraft?: () => void;
		onreview?: () => void;
		loading?: boolean;
		missing?: boolean;
		canEdit?: boolean;
		onset?: (name: string, value: string | null, secret: boolean) => void;
		ondelete?: (name: string) => void;
	}

	let { name, isDefault = false, vars = [], detail, draft = null, changed = 0, onturnon, ondraft, onreview, loading = false, missing = false, canEdit = false, onset, ondelete }: Props = $props();
</script>

<div class={["flex h-full min-w-0 flex-col gap-2.5 overflow-hidden rounded-(--r-3) border bg-(--panel) p-3", draft && !missing ? "border-dashed border-line-strong" : "border-line"]} data-environment-block data-missing={missing ? "" : undefined} data-draft={draft && !missing ? "" : undefined}>
	<div class="flex min-w-0 items-center gap-2">
		<Tag>Environment</Tag>
		{#if draft && !missing}<span class="inline-flex h-6 flex-none items-center rounded-(--r-2) bg-(--hover) px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)" data-draft-word>Draft</span>{/if}
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{missing || draft ? "" : (detail ?? "")}</span>
		{#if missing}<Status label="Missing" tone="warn" />{:else if isDefault}<Status label="Default" tone="ok" icon="check" />{/if}
	</div>
	<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg" title={name}>{name}</span>
	{#if missing}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This environment was deleted or is not in this workspace.</p>
	{:else if loading}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
	{:else if draft}
		<p class="m-0 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-draft-summary>{draft.summary}</p>
		<DraftFooter class="mt-auto" missing={draft.missing} {canEdit} busy={draft.busy} {onturnon} onopen={ondraft} />
	{:else}
		<ChangedFilesNotice count={changed} variant="block" {onreview} />
		<div class="min-h-0 overflow-y-auto" data-scroll><EnvVarList {vars} label={name} editable={canEdit} compact {onset} {ondelete} /></div>
	{/if}
</div>
