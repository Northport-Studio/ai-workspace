<script lang="ts" module>
	export type FeedbackKind = "feature" | "bug" | "other";
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Modal from "../Modal.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		kind: FeedbackKind;
		title: string;
		body: string;
		/** The page it is about, shown so the person knows it goes along: "/northport/w/asset-library". */
		page?: string;
		sending?: boolean;
		error?: string | null;
		onchange: (value: { kind?: FeedbackKind; title?: string; body?: string }) => void;
		onsubmit: () => void;
		onclose: () => void;
	}

	let { kind, title, body, page, sending = false, error = null, onchange, onsubmit, onclose }: Props = $props();

	/** General feedback first: most messages are neither an idea nor a problem. The contract calls it `other`. */
	const KINDS = [
		{ value: "other", label: "Feedback" },
		{ value: "feature", label: "Idea" },
		{ value: "bug", label: "Problem" },
	];
	/** The title is optional: the details stand in for it. One of the two is needed. */
	const ready = $derived(!!title.trim() || !!body.trim());
	const PLACEHOLDER: Record<FeedbackKind, string> = { feature: "What would make Yard better for you?", bug: "What went wrong?", other: "What do you think of Yard?" };
</script>

<!-- Feedback from anywhere in the app: what kind, a title, details. The page it was sent from goes along. -->
<Modal width={520} label="Send feedback" onclose={() => !sending && onclose()}>
	<form
		class="contents"
		data-dialog="feedback"
		onsubmit={(event) => {
			event.preventDefault();
			if (ready && !sending) onsubmit();
		}}
	>
		<DialogHeader title="Send feedback" description="It goes to the people who run Yard. They can see who sent it and from which page." />
		<DialogBody>
			<div class="flex flex-col gap-[12px]">
				<Segmented items={KINDS} value={kind} onchange={(v) => onchange({ kind: v as FeedbackKind })} label="Kind" />
				<TextField label="Title (optional)" name="feedback-title" placeholder={PLACEHOLDER[kind]} autofocus value={title} oninput={(v) => onchange({ title: v })} />
				<TextArea label="Details" placeholder={kind === "bug" ? "What you did, what you expected, what happened instead." : "Anything that helps us understand it."} rows={5} value={body} oninput={(v) => onchange({ body: v })} />
				{#if page}<span class="min-w-0 text-(length:--text-sm) leading-relaxed text-(--text-2)" data-feedback-page>Sent from <span class="break-all rounded-(--r-2) border border-line bg-bg-subtle px-1 py-px font-mono text-fg box-decoration-clone">{page}</span></span>{/if}
				{#if error}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}
			</div>
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="lg" disabled={sending} onclick={onclose}>Cancel</Button>
			<Button variant="primary" type="submit" size="lg" loading={sending} disabled={!ready}>Send</Button>
		</DialogFooter>
	</form>
</Modal>
