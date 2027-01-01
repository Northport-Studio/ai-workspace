<script lang="ts">
	/*
	 * An object chip that looks its object up (F48): Pane's ObjectChip, fed by the batching cache (`resolve.svelte.ts`).
	 * It shows the object's state (ok, deleted, no access, archived, loading) and its project's dot when it is in
	 * another project than the one in view. Under the pointer or the keyboard, after a moment, the hover preview opens.
	 */
	import { anchorTo, ObjectChip, portal } from "@yard/shared/ui";
	import { objectCache, type ObjectCache, type ObjectEntry } from "./resolve.svelte.ts";
	import { chipModel, hoverEntity, previewModel, type ChipFallback } from "./preview.ts";
	import HoverPreview from "./HoverPreview.svelte";

	interface Props {
		org: string;
		/** The object's `obj_…` id. */
		object: string;
		fallback?: ChipFallback;
		/** The project in view (its key): a chip of another project shows that project's dot. */
		inProject?: string | null;
		/** In running text. */
		inline?: boolean;
		/** No hover preview. */
		plain?: boolean;
		onremove?: () => void;
		cache?: ObjectCache;
		/** The catalog: draw this entry, do not look it up. */
		entry?: ObjectEntry;
		/** The catalog: the preview drawn in place under the chip. */
		open?: boolean;
	}

	let { org, object, fallback, inProject = null, inline = false, plain = false, onremove, cache: given, entry, open = false }: Props = $props();
	// The cache the caller gives, else the one the root layout set in context (read once, while the chip is created).
	const cache = given ?? objectCache();

	const DELAY = 350;
	const found = $derived(entry ?? cache.get(org, object));
	const chip = $derived(chipModel(found, org, fallback, inProject));
	// A mod's entity also shows its mods' `entity.hover` views, read in its project.
	const entity = $derived(hoverEntity(found.object?.kind, found.object?.refId));
	const workspaceId = $derived(found.object?.projectId ?? null);
	const uid = $props.id();

	let anchor = $state<HTMLElement>(); // ui-state: the chip, to place the preview by
	let shown = $state(false); // ui-state: the preview is open
	let at = $state({ left: 0, top: 0 }); // ui-state: where the preview is
	let timer: ReturnType<typeof setTimeout> | undefined;


	function show() {
		const el = anchor?.querySelector("a") ?? anchor?.firstElementChild ?? anchor;
		if (!el) return;
		const pos = anchorTo(el.getBoundingClientRect(), { width: 320, height: 150 }, "bottom-start");
		at = { left: pos.left, top: pos.top };
		shown = true;
	}
	const later = (fn: () => void) => {
		clearTimeout(timer);
		timer = setTimeout(fn, DELAY);
	};
	const enter = () => !plain && later(show);
	const leave = () => later(() => (shown = false));
	$effect(() => () => clearTimeout(timer));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span bind:this={anchor} class="contents" onpointerenter={enter} onpointerleave={leave} onfocusin={enter} onfocusout={leave} onkeydown={(e) => e.key === "Escape" && (shown = false)} aria-describedby={shown || open ? `${uid}-preview` : undefined}>
	<ObjectChip type={chip.type} id={chip.id} title={chip.title} href={chip.href} state={chip.state} project={chip.project} {inline} {onremove} />
</span>
{#if open}
	<div class="mt-1.5 w-[320px]"><HoverPreview static id="{uid}-preview" model={previewModel(found, org, fallback)} {entity} {workspaceId} /></div>
{:else if shown}
	<div use:portal>
		<HoverPreview id="{uid}-preview" model={previewModel(found, org, fallback)} {entity} {workspaceId} left={at.left} top={at.top} onpointerenter={() => clearTimeout(timer)} onpointerleave={leave} />
	</div>
{/if}
