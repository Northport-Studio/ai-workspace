<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Modal from "../Modal.svelte";
	import DialogFooter from "./DialogFooter.svelte";
	import DialogHeader from "./DialogHeader.svelte";

	interface Props {
		title: string;
		body: string;
		/** A verb for the action: "Delete project", "Archive". */
		confirmLabel: string;
		/** `accent` for reversible moves, `danger` for deletions. */
		tone?: "accent" | "danger";
		/** The action is in flight: the confirm button spins and both buttons lock. */
		busy?: boolean;
		/** Nothing can be confirmed: the only button left is Close, and the body says why. */
		informOnly?: boolean;
		onconfirm: () => void;
		oncancel: () => void;
		/** The confirm button stays off: a type-to-confirm phrase (in `children`) does not match yet. */
		confirmDisabled?: boolean;
		/** Choices that go with the confirm (a method, a checkbox, a type-to-confirm field), under the body. */
		children?: Snippet;
		/** More buttons between Cancel and the confirm button: "Stop and update" beside "Update when idle". */
		extraActions?: Snippet;
		/** `data-*` attributes for the dialog, for tests (`data-dialog`). */
		[key: `data-${string}`]: string | undefined;
	}

	let { title, body, confirmLabel, tone = "accent", busy = false, informOnly = false, confirmDisabled = false, onconfirm, oncancel, children, extraActions, ...data }: Props = $props();
</script>

<Modal width={460} label={title} onclose={() => !busy && oncancel()} {...data}>
	<DialogHeader {title} />
	<div class="flex flex-col gap-3 px-5 pt-1 pb-5">
		<p class="m-0 whitespace-pre-line text-(length:--text-md)/(--lh) text-fg" data-confirm-body>{body}</p>
		{@render children?.()}
	</div>
	<DialogFooter>
		<Button variant="secondary" size="md" disabled={busy} onclick={() => oncancel()}>{informOnly ? "Close" : "Cancel"}</Button>
		{#if !informOnly}
			{@render extraActions?.()}
			<Button variant={tone === "danger" ? "danger" : "primary"} size="md" loading={busy} disabled={confirmDisabled} onclick={() => onconfirm()}>{confirmLabel}</Button>
		{/if}
	</DialogFooter>
</Modal>
