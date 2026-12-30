<script lang="ts">
	/*
	 * A full-screen sheet on a phone: a header with its title and a close button, and the content below.
	 * The chat, the terminal and git open in one there instead of a floating or resizable window. It neither
	 * moves nor resizes, keeps clear of the notch and the home indicator, and ends above the on-screen
	 * keyboard (`visualViewport`), so a composer at its bottom stays in sight while typing.
	 */
	import { onMount, type Snippet } from "svelte";
	import { portal } from "../anchor.ts";
	import { dialogZ, isTopmost, onDialogsChange, registerDialog, trapTab } from "../dialog-stack.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** The title in the header, and the sheet's accessible name. */
		title: string;
		onclose: () => void;
		/** Beside the title in the header (tabs, a status). */
		header?: Snippet;
		/** Buttons before the close button. */
		actions?: Snippet;
		children: Snippet;
		/** Rendered in place, not moved to the end of the page: for a demo inside a frame. */
		inline?: boolean;
		/** No header of its own: the content brings one, with its own close button (the chat). */
		bare?: boolean;
		data?: Record<string, string>;
		/** `bottom`: a short sheet over a dimmed page, as tall as its content (the runner, who is here); the page is closed by tapping above it. */
		placement?: "full" | "bottom";
		/** A footer under the scrolling content (Invite people, New workspace). */
		footer?: Snippet;
	}

	let { title, onclose, header, actions, children, inline = false, bare = false, data = {}, placement = "full", footer }: Props = $props();
	const bottom = $derived(placement === "bottom");

	let panel = $state<HTMLDivElement>();
	let z = $state(50);
	/** The height the on-screen keyboard leaves (px); 0 while there is none. */
	let visible = $state(0);
	const uid = $props.id();

	onMount(() => {
		const entry = registerDialog();
		z = dialogZ(entry.id);
		const unsubscribe = onDialogsChange(() => (z = dialogZ(entry.id)));
		const previous = document.activeElement as HTMLElement | null;
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id) || !panel) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				onclose();
			} else trapTab(event, panel);
		};
		document.addEventListener("keydown", onKey, true);
		const vv = window.visualViewport;
		const fit = () => (visible = vv && vv.height < window.innerHeight - 1 ? vv.height + vv.offsetTop : 0);
		vv?.addEventListener("resize", fit);
		vv?.addEventListener("scroll", fit);
		fit();
		return () => {
			document.removeEventListener("keydown", onKey, true);
			vv?.removeEventListener("resize", fit);
			vv?.removeEventListener("scroll", fit);
			unsubscribe();
			entry.release();
			if (previous?.isConnected) previous.focus?.();
		};
	});

	const mount = (node: HTMLElement) => (inline ? undefined : portal(node));
</script>

<!--
	One element that stays where the sheet is written: the scrim and the panel are moved to the body, and without a
	parent of their own here, closing the sheet would also take away whatever follows it on the page.
-->
<div class="contents" data-sheet-host>
{#if bottom && !inline}
	<!-- The page above a bottom sheet: dimmed, and a tap on it closes the sheet. -->
	<div use:mount class="fixed inset-0 bg-[color-mix(in_srgb,var(--gray-12)_40%,transparent)]" style="z-index:{z}" aria-hidden="true" onclick={onclose} data-sheet-scrim></div>
{/if}
<div
	use:mount
	bind:this={panel}
	role="dialog"
	aria-modal={inline ? undefined : "true"}
	aria-labelledby={bare ? undefined : `${uid}-title`}
	aria-label={bare ? title : undefined}
	tabindex="-1"
	class={[
		inline ? "relative h-full" : bottom ? "fixed inset-x-0 bottom-0 max-h-[85dvh] rounded-t-(--r-3) shadow-overlay" : "fixed inset-x-0 top-0",
		"flex flex-col bg-(--panel) pl-[var(--safe-left)] pr-[var(--safe-right)] text-fg outline-none",
		!bottom && "pt-[var(--safe-top)]",
		visible && !bottom ? "" : "bottom-0 pb-[var(--safe-bottom)]",
	]}
	style="z-index:{z}{visible && !bottom ? `;height:${visible}px` : ''}"
	data-sheet-panel
	data-tap-region={title}
	{...data}
>
	{#if bottom}<span class="mx-auto mt-2 h-1 w-9 flex-none rounded-full bg-line-strong" aria-hidden="true"></span>{/if}
	{#if !bare}
	<div class={["flex min-h-14 flex-none items-center gap-1 pl-4 pr-1", !bottom && "border-b border-line"]}>
		<h2 id="{uid}-title" class="m-0 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{title}</h2>
		<div class="flex min-w-0 flex-1 items-center gap-1">{@render header?.()}</div>
		{@render actions?.()}
		<button type="button" class="grid size-11 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Close" data-sheet-close onclick={onclose}>
			<Icon name="x" size={20} />
		</button>
	</div>
	{/if}
	<div class={["flex min-h-0 flex-1 flex-col", bottom ? "overflow-y-auto" : "overflow-hidden"]}>
		{@render children()}
	</div>
	{#if footer}<div class="flex flex-none gap-2 border-t border-line p-3">{@render footer()}</div>{/if}
</div>
</div>
