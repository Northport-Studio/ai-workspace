<script lang="ts" module>
	export interface OutputShot {
		path: string;
		src: string;
		/** "Before", "After · v2", "18 Oct, 10:15". */
		label: string;
		side: "before" | "after";
	}
	/** One subject's pictures: a before and an after, its versions, or one picture. */
	export interface OutputShotSet {
		key: string;
		title: string;
		section: "pairs" | "screens" | "attached";
		/** Oldest first; the last is the latest. */
		shots: OutputShot[];
	}
</script>

<script lang="ts">
	// The Screenshots card of an item's Outputs tab (W13, ported from the project page): the pictures the agent saved,
	// in sets by what they show. A before and an after show as a pair that opens to compare; a subject with versions
	// shows its latest and the count; one picture opens on its own. A long list folds. Stateless: the host sorts the
	// sets (`screenshotSets`) and opens what is picked.
	import Button from "../Button.svelte";

	interface Props {
		sets: OutputShotSet[];
		/** How many sets show; the rest wait for "Show all". */
		max?: number;
		all?: boolean;
		onall?: () => void;
		onopen: (set: OutputShotSet) => void;
		class?: string;
	}

	let { sets, max = 8, all = false, onall, onopen, class: klass = "" }: Props = $props();

	const TITLES = { pairs: "Before and after", screens: "Screens", attached: "Attached" } as const;
	const total = $derived(sets.reduce((n, s) => n + s.shots.length, 0));
	const sections = $derived.by(() => {
		let room = all ? Infinity : max;
		return (["pairs", "screens", "attached"] as const)
			.map((id) => {
				const of = sets.filter((s) => s.section === id);
				const shown = of.slice(0, Math.max(0, room));
				room -= shown.length;
				return { id, title: TITLES[id], shown };
			})
			.filter((s) => s.shown.length > 0);
	});
	const before = (set: OutputShotSet) => set.shots.find((s) => s.side === "before") ?? set.shots[0]!;
	const after = (set: OutputShotSet) => set.shots.findLast((s) => s.side === "after") ?? set.shots.at(-1)!;
</script>

{#if sets.length}
	<section class="p-card {klass}" aria-label="Screenshots" data-output-screenshots>
		<header class="p-card-head"><b>Screenshots</b><span class="p-c3 count">{total === 1 ? "1 picture" : `${total} pictures`}{sets.length !== total ? ` in ${sets.length} sets` : ""}</span></header>
		<div class="p-card-body body">
			{#each sections as section (section.id)}
				<section aria-label={section.title}>
					{#if sections.length > 1}<h3 class="sub">{section.title}</h3>{/if}
					<ul class="grid" class:pairs={section.id === "pairs"}>
						{#each section.shown as set (set.key)}
							{@const many = set.shots.length}
							<li>
								<button type="button" class="shot" title={many > 1 ? `Compare ${set.title}` : set.title} data-output-shot={set.key} onclick={() => onopen(set)}>
									{#if section.id === "pairs"}
										<span class="two">
											{#each [before(set), after(set)] as shot, i (shot.path)}
												<span class="frame"><img src={shot.src} alt="{set.title}, {i ? 'after' : 'before'}" loading="lazy" /><span class="tag">{i ? "After" : "Before"}</span></span>
											{/each}
										</span>
									{:else}
										<span class="frame"><img src={after(set).src} alt={set.title} loading="lazy" />{#if many > 1}<span class="tag">{after(set).label}</span>{/if}</span>
									{/if}
									<span class="name"><span class="ell">{set.title}</span>{#if many > 1}<span class="p-c3">{section.id === "pairs" ? "Compare" : `${many} versions`}</span>{/if}</span>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
			{#if sets.length > max && onall}<Button size="sm" variant="link" onclick={onall}>{all ? "Show fewer" : `Show all ${sets.length}`}</Button>{/if}
		</div>
	</section>
{/if}

<style>
	.count {
		margin-left: auto;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.sub {
		margin: 0 0 var(--s1);
		color: var(--text-2);
		font-size: var(--text-sm);
		font-weight: 500;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grid.pairs {
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
	}
	.shot {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		width: 100%;
		min-width: 0;
		padding: 0;
		border: none;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s1);
	}
	.frame {
		position: relative;
		display: block;
		min-width: 0;
	}
	.frame img {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 10;
		object-fit: cover;
		object-position: top;
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--sunken);
	}
	.shot:hover img {
		border-color: var(--line-strong);
	}
	.tag {
		position: absolute;
		top: var(--s1);
		left: var(--s1);
		padding: 0 var(--s1);
		border-radius: var(--r-2);
		background: var(--raised);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.name {
		display: flex;
		gap: var(--s2);
		align-items: baseline;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.ell {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	@media (max-width: 640px) {
		.grid,
		.grid.pairs {
			grid-template-columns: 1fr 1fr;
		}
		.grid.pairs {
			grid-template-columns: 1fr;
		}
	}
</style>
