<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";

	interface Props {
		title: string;
		body: string;
		confirmLabel: string;
		/** `accent` for reversible moves, `danger` for deletions. */
		tone?: "accent" | "danger";
		/** The action is in flight: the confirm button spins and both buttons lock. */
		busy?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
		/** Choices that go with the confirm (a method, a checkbox), under the body. */
		children?: Snippet;
	}

	let { title, body, confirmLabel, tone = "accent", busy = false, onconfirm, oncancel, children }: Props = $props();
</script>

<Modal width={460} label={title} onclose={() => !busy && oncancel()}>
	<div class="flex flex-col gap-[8px] p-[20px]">
		<h2 class="m-0 text-[16px] font-semibold">{title}</h2>
		<p class="m-0 whitespace-pre-line text-[13px] leading-[1.55] text-fg-2">{body}</p>
		{@render children?.()}
	</div>
	<div class="flex justify-end gap-[8px] border-t border-line px-[20px] py-[12px]">
		<Button variant="ghost" size="sm" disabled={busy} onclick={() => oncancel()}>Cancel</Button>
		<Button variant={tone === "danger" ? "danger" : "ink"} size="sm" class="!px-[14px]" loading={busy} onclick={() => onconfirm()}>{confirmLabel}</Button>
	</div>
</Modal>
