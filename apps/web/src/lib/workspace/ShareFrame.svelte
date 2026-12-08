<script lang="ts">
	/* The frame of a Share "<name>" dialog (a workspace's members, a doc's public link): its heading, body and footer. */
	import type { Snippet } from "svelte";
	import { DialogBody, DialogFooter, DialogHeader, Modal } from "@yard/shared/ui";

	interface Props {
		/** What is shared: the dialog says Share "<title>". */
		title: string;
		/** Under the heading. */
		description?: string;
		/** `data-dialog` on the dialog's contents. */
		dialog: string;
		/** The body's spacing. */
		bodyClass: string;
		footerJustify?: "between" | "end";
		onclose: () => void;
		children: Snippet;
		footer: Snippet;
	}

	let { title, description, dialog, bodyClass, footerJustify = "end", onclose, children, footer }: Props = $props();
</script>

<Modal width={520} label={`Share "${title}"`} {onclose}>
	<div class="contents" data-dialog={dialog}>
		<DialogHeader title={`Share "${title}"`} {description} gap={8} />
		<DialogBody class={bodyClass}>{@render children()}</DialogBody>
		<DialogFooter justify={footerJustify}>{@render footer()}</DialogFooter>
	</div>
</Modal>
