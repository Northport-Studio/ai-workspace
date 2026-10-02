<script lang="ts">
	import { onDestroy, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { floating } from "./floating.ts";

	interface Props {
		text: string;
		placement?: Placement;
		/** The trigger: a button, icon button or any focusable element. */
		children: Snippet;
	}

	let { text, placement = "top", children }: Props = $props();

	const uid = $props.id();
	const DELAY = 400;
	let host = $state<HTMLSpanElement | null>(null);
	let shown = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function show(delay: number) {
		clearTimeout(timer);
		timer = setTimeout(() => (shown = true), delay);
	}

	function hide() {
		clearTimeout(timer);
		shown = false;
	}

	onDestroy(() => clearTimeout(timer));
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && shown && hide()} />

<span
	bind:this={host}
	role="presentation"
	class="inline-flex"
	aria-describedby={shown ? uid : undefined}
	onpointerenter={() => show(DELAY)}
	onpointerleave={hide}
	onpointerdown={hide}
	onfocusin={(e) => (e.target as HTMLElement).matches(":focus-visible") && show(0)}
	onfocusout={hide}
>
	{@render children()}
</span>

{#if shown && text}
	<span
		use:portal
		use:floating={{ anchor: host, placement, gap: 6 }}
		id={uid}
		role="tooltip"
		class="pointer-events-none z-[80] whitespace-nowrap rounded-[6px] bg-fg px-[7px] py-[4px] text-[11.5px] font-medium leading-[1.3] text-on-light shadow-toast"
	>
		{text}
	</span>
{/if}
