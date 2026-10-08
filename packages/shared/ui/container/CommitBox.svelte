<script lang="ts">
	import Button from "../Button.svelte";
	import TextArea from "../TextArea.svelte";

	interface Props {
		message: string;
		placeholder?: string;
		/** The commit is being created. */
		busy?: boolean;
		/** Nothing to commit. */
		disabled?: boolean;
		oninput: (value: string) => void;
		/** Also fired by Ctrl/⌘ + Enter in the field. */
		oncommit: () => void;
	}

	let { message, placeholder = "Commit message", busy = false, disabled = false, oninput, oncommit }: Props = $props();

	const blocked = $derived(disabled || busy || !message.trim());

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !blocked) {
			event.preventDefault();
			oncommit();
		}
	}
</script>

<div class="flex flex-col gap-[8px]">
	<TextArea value={message} rows={2} {placeholder} disabled={disabled || busy} {oninput} onkeydown={keydown} />
	<div class="flex justify-end">
		<Button variant="primary" size="sm" loading={busy} disabled={blocked} onclick={() => oncommit()}>Commit</Button>
	</div>
</div>
