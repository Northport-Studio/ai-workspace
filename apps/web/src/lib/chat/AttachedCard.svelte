<script lang="ts">
	/*
	 * A card in a chat for an item or automation it made or is attached to: what it is, how it stands now, and what a
	 * person does next (give a secret its value, turn it on, run it once, open it). Stateless: `AttachedThings`.
	 */
	import type { ChatAttachment } from "@yard/shared/contract";
	import { Badge, Button, Icon } from "@yard/shared/ui";
	import SecretsNeeded from "#lib/automations/SecretsNeeded.svelte";
	import { ATTACHED, type AttachedThings } from "./attached.svelte.ts";

	interface Props {
		attachment: ChatAttachment;
		things: AttachedThings;
		/** "Made" or "Attached to". */
		verb?: "made" | "attached";
	}

	let { attachment, things, verb = "attached" }: Props = $props();

	$effect(() => things.show(attachment));
	const v = $derived(things.view(attachment));
</script>

<article class="p-card attached" aria-label={v.title} data-attached-card={v.kind} data-attached-id={v.id}>
	<header class="top">
		<Icon name={ATTACHED[v.kind].icon} size={16} />
		<div class="what">
			<div class="p-c3 p-sm">{verb === "made" ? "Made" : "Attached to"} {ATTACHED[v.kind].what}</div>
			<b class="title">{v.title}</b>
		</div>
		{#if v.badge}<Badge tone={v.badge.tone}>{v.badge.label}</Badge>{/if}
	</header>
	{#if v.detail}<p class="p-c2 detail">{v.detail}</p>{/if}
	{#each v.problems as problem (problem)}<p class="problem" role="alert">{problem}</p>{/each}
	{#if v.needs.length}<SecretsNeeded names={v.needs} busy={v.busy} onsave={(name, value) => things.saveSecret(v, name, value)} />{/if}
	{#if !v.gone}
		<div class="acts">
			{#if v.canTurnOn}<Button size="sm" variant="primary" icon="circle-play" loading={v.busy} disabled={!!v.needs.length} title={v.needs.length ? "Give its secrets a value first" : undefined} onclick={() => void things.turnOn(v)} data-attached-turn-on>Turn on</Button>{/if}
			{#if v.canRun}<Button size="sm" icon="play" loading={v.busy} onclick={() => void things.run(v)} data-attached-run>Run once</Button>{/if}
			{#if v.href}<Button size="sm" href={v.href} data-attached-open>{ATTACHED[v.kind].open}</Button>{/if}
		</div>
	{/if}
</article>

<style>
	.attached {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		max-width: 560px;
		padding: var(--s2);
	}
	.top {
		display: flex;
		align-items: flex-start;
		gap: var(--s1);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.title {
		font-weight: 550;
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
	}
	.problem {
		color: var(--danger-text);
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1);
	}
</style>
