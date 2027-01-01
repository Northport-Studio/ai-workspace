<script lang="ts">
	import { Button, ConfirmDialog } from "@yard/shared/ui";
	import type { ModSwitchAsk } from "./switch-ask.svelte.ts";

	interface Props {
		ask: ModSwitchAsk;
	}

	let { ask }: Props = $props();
</script>

{#if ask.question}
	{@const q = ask.question}
	<ConfirmDialog title={q.title} body={q.body} confirmLabel={q.confirmLabel} tone={q.tone} onconfirm={() => ask.answer("confirm")} oncancel={() => ask.answer("cancel")} data-dialog="mod-switch-ask">
		{#if ask.conflict?.mods.length}
			<ul class="m-0 flex list-none flex-col gap-1 p-0" data-switch-mods>
				{#each ask.conflict.mods as mod (mod.id)}
					<li class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
						<span class="size-1.5 shrink-0 rounded-full {mod.on ? 'bg-ok' : 'bg-(--text-2)'}"></span>
						<span class="font-medium text-fg">{mod.name}</span>
						<span class="text-(--text-2)">{mod.on ? "on" : "off"}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#snippet extraActions()}
			{#if q.aloneLabel}
				<Button variant="secondary" size="md" onclick={() => ask.answer("alone")}>{q.aloneLabel}</Button>
			{/if}
		{/snippet}
	</ConfirmDialog>
{/if}
