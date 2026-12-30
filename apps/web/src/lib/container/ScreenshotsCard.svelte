<script lang="ts">
	/*
	 * The Screenshots card of a project's page: the pictures in its `.yard/screenshots/` and `uploads/`
	 * (`projectScreenshots`), sorted into sets by what they show (`screenshotSets`). A before and an after show as a
	 * pair that opens side by side or with a slider (`ScreenshotCompare`); a subject with several versions shows its
	 * latest, with the count, and opens on its history; a single picture opens in the lightbox, stepping through every
	 * latest picture. The pictures people attached show apart, under Attached. A long set of sets is folded.
	 * Hidden while there are none.
	 */
	import { ImageLightbox, Card } from "@yard/shared/ui";
	import { fileName } from "#lib/chat/feed.ts";
	import { type OpenPictures, type ViewerImage, openPictures } from "#lib/chat/image-viewer.svelte.ts";
	import { screenshotSets, type ScreenshotSet } from "./project-screenshots.ts";
	import ScreenshotCompare from "./ScreenshotCompare.svelte";

	interface Props {
		/** The pictures' paths, relative to the project's directory, in the order `projectScreenshots` gives. */
		paths: string[];
		/** Where a picture loads from. */
		srcOf: (path: string) => string;
		/** Where a picture's file opens (Files). */
		hrefOf: (path: string) => string;
	}

	let { paths, srcOf, hrefOf }: Props = $props();

	/** How many sets show before "Show all". */
	const FOLDED = 8;
	let all = $state(false); // ui-state: all screenshots are shown

	const sets = $derived(screenshotSets(paths));
	const pairs = $derived(sets.filter((set) => !set.attached && set.before.length > 0 && set.after.length > 0));
	const screens = $derived(sets.filter((set) => !set.attached && !(set.before.length > 0 && set.after.length > 0)));
	const attached = $derived(sets.filter((set) => set.attached));
	/** The sections, each folded with the others to `FOLDED` sets in all. */
	const sections = $derived.by(() => {
		let room = all ? Infinity : FOLDED;
		return [
			{ id: "pairs", title: "Before and after", sets: pairs },
			{ id: "screens", title: pairs.length ? "Screens" : "", sets: screens },
			{ id: "attached", title: "Attached", sets: attached },
		]
			.map((section) => {
				const shown = section.sets.slice(0, room);
				room -= shown.length;
				return { ...section, shown };
			})
			.filter((section) => section.shown.length > 0);
	});
	const titled = $derived(sections.length > 1 || attached.length > 0);

	/** The lightbox steps through the latest picture of every set, in the order they show. */
	const latest = $derived<ViewerImage[]>(
		sets.map((set) => {
			const path = (set.after[0] ?? set.before[0])!.path;
			const slash = path.lastIndexOf("/");
			return { path, src: srcOf(path), name: fileName(path), location: slash > 0 ? path.slice(0, slash) : undefined, href: hrefOf(path) };
		}),
	);
	let viewer = $state.raw<OpenPictures | null>(null); // ui-state: the pictures open in the lightbox
	let comparing = $state<ScreenshotSet | null>(null); // ui-state: the compare dialog is open for this set

	const count = (set: ScreenshotSet) => set.before.length + set.after.length;
	function open(set: ScreenshotSet) {
		if (count(set) > 1) comparing = set;
		else viewer = openPictures(latest, sets.indexOf(set));
	}
	const total = $derived(paths.length);
	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
	const THUMB = "aspect-[16/10] w-full rounded-(--r-2) border border-line bg-bg-subtle object-cover object-top";
	const TAG = "pointer-events-none absolute left-1.5 top-1.5 rounded-(--r-2) bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) shadow-sm";
</script>

{#if sets.length > 0}
	<Card page title="Screenshots" id="screenshots" data={{ "data-project-card": "screenshots" }}>
		{#snippet actions()}{total === 1 ? "1 picture" : `${total} pictures`}{sets.length !== total ? ` in ${sets.length} sets` : ""}{/snippet}
		<div class="flex flex-col gap-4" data-project-screenshots>
			{#each sections as section (section.id)}
				<section class="flex min-w-0 flex-col gap-2" aria-label={section.title || "Screenshots"} data-screenshot-section={section.id}>
					{#if titled && section.title}<h3 class="m-0 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{section.title}</h3>{/if}
					<ul class="m-0 grid list-none gap-3 p-0 {section.id === 'pairs' ? 'grid-cols-[repeat(auto-fill,minmax(320px,1fr))] max-sm:grid-cols-1' : 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))] max-sm:grid-cols-2'}" aria-label={section.title || "Screenshots"}>
						{#each section.shown as set (set.key)}
							{@const many = count(set)}
							{@const head = (set.after[0] ?? set.before[0])!}
							<li class="min-w-0">
								<button type="button" class="group flex w-full min-w-0 flex-col gap-1 border-none bg-transparent p-0 text-left" title={many > 1 ? `Compare ${set.title}` : head.path} data-project-screenshot={head.path} data-screenshot-set={set.key} onclick={() => open(set)}>
									{#if section.id === "pairs"}
										<span class="grid w-full grid-cols-2 gap-1.5">
											{#each [set.before[0]!, set.after[0]!] as shot, i (shot.path)}
												<span class="relative block min-w-0">
													<img src={srcOf(shot.path)} alt="{set.title}, {i ? 'after' : 'before'}" loading="lazy" class="{THUMB} group-hover:border-line-strong" />
													<span class={TAG}>{i ? "After" : "Before"}</span>
												</span>
											{/each}
										</span>
									{:else}
										<span class="relative block w-full">
											{#if many > 1}<span class="absolute inset-x-1.5 -top-1 h-2 rounded-(--r-2) border border-line bg-bg-subtle" aria-hidden="true"></span>{/if}
											<img src={srcOf(head.path)} alt={set.title} loading="lazy" class="relative {THUMB} group-hover:border-line-strong" />
											{#if many > 1}<span class={TAG}>{head.label}</span>{/if}
										</span>
									{/if}
									<span class="flex min-w-0 items-baseline gap-2">
										<span class="truncate text-(length:--text-sm)/(--lh) text-fg">{set.title}</span>
										{#if many > 1}<span class="shrink-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{section.id === "pairs" ? (many > 2 ? `${many} pictures · Compare` : "Compare") : `${many} versions`}</span>{/if}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
		{#if sets.length > FOLDED}<button type="button" class={LINK} aria-expanded={all} data-project-screenshots-more onclick={() => (all = !all)}>{all ? "Show fewer" : `Show all ${sets.length}`}</button>{/if}
	</Card>
	{#if viewer}
		<ImageLightbox images={viewer.images} index={viewer.index} comment="" onindex={(i) => viewer && (viewer = { ...viewer, index: i })} onclose={() => (viewer = null)} onopen={() => (viewer = null)} />
	{/if}
	{#if comparing}
		<ScreenshotCompare set={comparing} {srcOf} {hrefOf} onclose={() => (comparing = null)} />
	{/if}
{/if}
