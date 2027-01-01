<script lang="ts">
	/*
	 * Hover previews for the entity refs in a block of text (F48): a mention chip (`[data-mention-key]`, as the
	 * markdown and the composer write them) or an object chip that carries its ref (`[data-ref]`, `item:SHED-41`).
	 * Under the pointer or the keyboard, after a moment, the same `HoverPreview` as an object chip opens, with the mods'
	 * `entity.hover` views for a mod's entity. A file link keeps its own file card; a ref with no kind shows nothing.
	 *
	 *   <RefHover workspaceId={project.id}>{@html html(text)}</RefHover>
	 */
	import type { Snippet } from "svelte";
	import { anchorTo, portal } from "@yard/shared/ui";
	import HoverPreview from "./HoverPreview.svelte";
	import { hoverEntity, refPreviewModel, type PreviewModel } from "./preview.ts";

	interface Props {
		/** The project (workspace) the text is in: a mod entity's views read from it. */
		workspaceId?: string | null;
		children: Snippet;
	}

	let { workspaceId = null, children }: Props = $props();

	const DELAY = 350;
	const SELECTOR = "[data-mention-key]:not([data-file-link]), [data-ref]";
	const uid = $props.id();

	let shown = $state<{ model: PreviewModel; entity: { id: string; kind: string } | null; left: number; top: number } | null>(null); // ui-state: the open preview
	let anchor: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	/** The ref a chip names, and its words. */
	function refOf(el: HTMLElement): { key: string; title: string | null } | null {
		const key = el.dataset.mentionKey ?? el.dataset.ref ?? "";
		if (!key) return null;
		let title: string | null = null;
		try {
			const ref = JSON.parse(el.dataset.mentionRef ?? "null") as { label?: unknown } | null;
			if (typeof ref?.label === "string") title = ref.label;
		} catch {
			// A chip without its ref: its text says it.
		}
		title ??= el.querySelector(".mention-chip-text, .p-chip-title")?.textContent?.replace(/^[@#]/, "") ?? el.getAttribute("aria-label") ?? null;
		return { key, title };
	}

	function open(el: HTMLElement) {
		const ref = refOf(el);
		const model = ref ? refPreviewModel(ref.key, ref.title) : null;
		if (!ref || !model || !el.isConnected) return close();
		const at = ref.key.indexOf(":");
		const pos = anchorTo(el.getBoundingClientRect(), { width: 320, height: 150 }, "bottom-start");
		anchor?.removeAttribute("aria-describedby");
		anchor = el;
		el.setAttribute("aria-describedby", `${uid}-preview`);
		shown = { model, entity: hoverEntity(ref.key.slice(0, at), ref.key.slice(at + 1)), left: pos.left, top: pos.top };
	}

	function close() {
		anchor?.removeAttribute("aria-describedby");
		anchor = null;
		shown = null;
	}

	const later = (fn: () => void) => {
		clearTimeout(timer);
		timer = setTimeout(fn, DELAY);
	};
	const chipOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>(SELECTOR) : null);

	function enter(event: Event) {
		const el = chipOf(event);
		if (!el) return;
		if (el === anchor) return clearTimeout(timer);
		later(() => open(el));
	}
	function leave(event: PointerEvent | FocusEvent) {
		const el = chipOf(event);
		if (!el) return;
		// Moving within the chip (onto its icon) is not leaving it.
		if (event.relatedTarget instanceof Node && el.contains(event.relatedTarget)) return;
		later(close);
	}

	$effect(() => () => clearTimeout(timer));
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="contents" data-ref-hover onpointerover={enter} onpointerout={leave} onfocusin={enter} onfocusout={leave} onkeydown={(e) => e.key === "Escape" && close()}>
	{@render children()}
</div>
{#if shown}
	<div use:portal>
		<HoverPreview id="{uid}-preview" model={shown.model} entity={shown.entity} {workspaceId} left={shown.left} top={shown.top} onpointerenter={() => clearTimeout(timer)} onpointerleave={() => later(close)} />
	</div>
{/if}
