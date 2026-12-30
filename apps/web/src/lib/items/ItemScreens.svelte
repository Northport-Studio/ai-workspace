<script lang="ts">
	/*
	 * The item's Screens (step W19): the prototypes its work links (Pane's `.p-protos`), each with its pins (the open
	 * comments on its screens), Refine (open it to change it with its agent) and Implement (Start work on the item with
	 * the prototype as what to build); then the screenshots its agent took. Stateless: the page hands in the data.
	 */
	import { Button, EmptyState, Icon } from "@yard/shared/ui";

	export interface ScreenProto {
		id: string;
		title: string;
		href?: string;
		thumb?: string | null;
		screens?: number;
		pins?: number;
	}

	interface Props {
		protos: ScreenProto[];
		shots?: { path: string; href: string; name: string }[];
		/** Start work is possible (the item is open and not already worked on). */
		canImplement?: boolean;
		implementing?: string | null;
		onrefine?: (id: string) => void;
		onimplement?: (id: string) => void;
	}

	let { protos, shots = [], canImplement = true, implementing = null, onrefine, onimplement }: Props = $props();
</script>

<div class="screens" data-item-screens>
	{#if !protos.length && !shots.length}
		<EmptyState title="No screens yet" icon="app-window">Prototypes linked to the item, and the screenshots its agent takes of its previews, show here.</EmptyState>
	{/if}
	{#if protos.length}
		<div class="p-protos grid" data-item-protos>
			{#each protos as p (p.id)}
				<div class="card" data-item-proto={p.id}>
					<a class="p-proto" href={p.href}>
						<span class="p-proto-thumb thumb">
							{#if p.thumb}<img src={p.thumb} alt="" />{:else}<Icon name="app-window" class="p-i" />{/if}
							{#if p.pins}<span class="p-pin pin" title={`${p.pins} open ${p.pins === 1 ? "pin" : "pins"}`}>{p.pins}</span>{/if}
						</span>
						<b class="t">{p.title}</b>
						<span class="p-c3 m">{p.screens ? `${p.screens} ${p.screens === 1 ? "screen" : "screens"}` : "Prototype"}{p.pins ? ` · ${p.pins} open ${p.pins === 1 ? "pin" : "pins"}` : ""}</span>
					</a>
					<div class="acts">
						{#if onrefine}<Button size="sm" icon="pencil" onclick={() => onrefine(p.id)} data-proto-refine>Refine</Button>{/if}
						{#if onimplement}<Button size="sm" variant="primary" icon="play" disabled={!canImplement} loading={implementing === p.id} onclick={() => onimplement(p.id)} data-proto-implement>Implement</Button>{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
	{#if shots.length}
		<h3 class="p-c3 h">Screenshots</h3>
		<div class="p-protos grid">
			{#each shots as s (s.path)}
				<a class="p-proto" href={s.href}>
					<span class="p-proto-thumb"><img src={s.href} alt={s.name} loading="lazy" /></span>
					<span class="p-c3 m">{s.name}</span>
				</a>
			{/each}
		</div>
	{/if}
</div>

<style>
	.screens {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.grid {
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		padding: 0;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.thumb {
		position: relative;
		display: grid;
		place-items: center;
		background: var(--panel);
		color: var(--text-3);
	}
	.thumb img,
	.p-proto-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.pin {
		top: var(--s1);
		right: var(--s1);
		display: grid;
		place-items: center;
	}
	.t {
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.m {
		font-size: var(--text-sm);
	}
	.acts {
		display: flex;
		gap: var(--s1);
	}
	.h {
		margin: var(--s2) 0 0;
		font-size: var(--text-sm);
		font-weight: 500;
	}
</style>
