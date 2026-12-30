<script lang="ts">
	/* A doc's new chat before its first message: what it is for, and questions to start it with. */
	import { Icon } from "@yard/shared/ui";

	interface Props {
		docTitle: string;
		/** A doc is open (else the library is). */
		onDoc: boolean;
		onask: (text: string) => void;
	}

	let { docTitle, onDoc, onask }: Props = $props();

	const docSuggestions = $derived(
		onDoc
			? [`What's still missing before we write the spec?`, `Sum up what ${docTitle === "Untitled" ? "this doc" : docTitle} says`, "Which screens does this touch?"]
			: ["Sum up the docs of this library", "Which projects are still open, and where do they stand?", "What should we start next?"],
	);
</script>

<div class="flex min-h-0 flex-1 flex-col justify-end gap-2 p-3" data-chat-empty data-side-body="new">
	<h3 class="m-0 text-(length:--text-md)/(--lh) font-semibold">New chat on {docTitle}</h3>
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Questions you send from the composer are answered here. Reply here to keep a thread going.</p>
	<div class="flex flex-col items-start gap-1.5 pt-1">
		{#each docSuggestions as text (text)}
			<button type="button" class="inline-flex min-h-8 items-center gap-2 rounded-(--r-2) border border-line bg-bg px-2.5 py-1 text-left text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)" data-chat-suggestion onclick={() => onask(text)}><Icon name="message-square" size={12} class="flex-none text-(--text-2)" />{text}</button>
		{/each}
	</div>
</div>
