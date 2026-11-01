<script lang="ts">
	import { ResourceChip, ResourceRow, Tag } from "@yard/shared/ui";
	import type { EntityKind, EntityRef } from "@yard/shared/entity";

	type Props = { as: "chip" | "row"; variant?: "row" | "section" | "card" | "pick" | "nav"; tag?: string; aside?: string; picked?: boolean; taken?: string; kind: string; label: string; size?: "sm" | "md"; removable?: boolean; state?: "default" | "changed" | "missing" | "loading" | "failed"; tone?: "default" | "accent" | "linked"; note?: string; progress?: number; depth?: number; selected?: boolean; current?: boolean; meta?: string; status?: string; expanded?: boolean; trailing?: boolean };
	let { as, variant, tag: tagWord, aside, picked, taken, kind, label, size, removable, state: chipState, tone, note, progress, depth, selected, current, meta, status, expanded, trailing }: Props = $props();

	const ref = $derived<EntityRef>({ kind: kind as EntityKind, id: `${kind}-1`, label });
	let open = $state(false);
	let opened = $state(0);
	$effect(() => {
		open = expanded ?? false;
	});
</script>

{#snippet tag()}<Tag>+34</Tag>{/snippet}

{#if as === "chip"}
	<ResourceChip {ref} {size} {removable} state={chipState} {tone} note={note || undefined} progress={progress || undefined} onretry={() => {}} onopen={() => opened++} onremove={() => opened--} />
{:else}
	<div class="w-80">
		<ResourceRow {variant} tag={tagWord || undefined} aside={aside ? [aside] : []} picked={picked ?? false} taken={taken || undefined} ref={variant && variant !== "row" ? undefined : ref} label={label} {depth} {selected} {current} meta={meta || undefined} status={status ? { label: status, tone: "info" } : undefined} expanded={open} onopen={() => opened++} ontoggle={() => (open = !open)} trailing={trailing ? tag : undefined} />
	</div>
{/if}
