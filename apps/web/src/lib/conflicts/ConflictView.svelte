<script lang="ts">
	/*
	 * One conflict under review, in conflict mode (A23): text is settled clash by clash in the three-way view
	 * (`ThreeWay`, ours / where both started / theirs) and written with "Mark resolved"; pictures and other files are
	 * settled whole. What it does lives in `ConflictReview`; this lays it out. The page lists the conflicts.
	 */
	import { Banner, Button, ConflictFilePick, Spinner } from "@yard/shared/ui";
	import { sideName, type ConflictReview } from "./review.svelte.ts";
	import ThreeWay from "./ThreeWay.svelte";
	import { fromReview, pickOfChoice } from "./three-way.ts";

	interface Props {
		review: ConflictReview;
		/** Editors settle conflicts; viewers only look. */
		canEdit: boolean;
		/** One clash at a time, as cards. */
		phone?: boolean;
		/** "Ask the agent" was pressed and the request went out: the chat it went to can be shown. */
		onasked?: (chatId: string) => void;
	}

	let { review, canEdit, phone = false, onasked }: Props = $props();

	const detail = $derived(review.detail);
	const name = $derived(detail ? (detail.title ?? detail.path.split("/").pop() ?? detail.path) : "");
	const oursName = $derived(detail ? sideName(detail.ours) : "");
	const theirsName = $derived(detail ? sideName(detail.theirs) : "");
	const where = $derived(detail?.container ? `in project ${detail.container}` : "in the workspace");
	const hunks = $derived(fromReview(review.hunks, (side) => (side === "both" ? "both sides alike" : side === "ours" ? oursName : theirsName)));

	/** What happened, in a sentence. */
	const story = $derived.by(() => {
		if (!detail) return "";
		switch (detail.source) {
			case "sync-back":
				return `${theirsName} was taken back into the workspace, but the workspace had changed the same part of ${name} meanwhile.`;
			case "transfer":
				return `${theirsName} copied ${name} back, but the workspace had changed the same part of it meanwhile.`;
			case "save":
				return `${theirsName} saved ${name}, but it had changed on the same lines since it was opened.`;
			default:
				return `${theirsName} changed ${name} on disk while ${oursName} was editing the same lines.`;
		}
	});

	const textOf = (index: number): string => {
		const choice = review.choices[index];
		return typeof choice === "object" && choice ? choice.text : "";
	};

	async function ask() {
		const chatId = await review.askAgent();
		if (chatId) onasked?.(chatId);
	}
</script>

{#if review.loading && !detail}
	<div class="p-c2 waiting"><Spinner />Reading both versions…</div>
{:else if !detail}
	<div class="pad"><Banner tone="red">{review.error ?? "This conflict could not be read."}</Banner></div>
{:else}
	<article class="conflict" data-conflict={detail.id} data-conflict-kind={detail.kind}>
		<header class="about">
			<div class="title">
				<h2 class="p-ell">{name}</h2>
				<span class="p-ell p-c2"><span class="mono">{detail.path}</span>, {where}</span>
			</div>
			<p class="p-c2">{story} Both versions are kept until someone decides.</p>
			<div class="sides p-c2">
				<span><strong>Ours:</strong> {oursName}, in the file now</span>
				<span><strong>Theirs:</strong> {theirsName}</span>
			</div>
		</header>

		{#if review.error}<Banner tone="red">{review.error}</Banner>{/if}

		{#if detail.kind === "text" && detail.text}
			<ThreeWay
				path={detail.path}
				oursLabel={oursName}
				theirsLabel={theirsName}
				{hunks}
				pickOf={(index) => pickOfChoice(review.choices[index])}
				{textOf}
				editing={review.editing}
				disabled={review.busy}
				{canEdit}
				{phone}
				ontake={(index, side) => review.choose(index, side)}
				onedit={(index) => review.edit(index)}
				ontext={(index, text) => review.setText(index, text)}
				onresolve={() => void review.resolveText()}
				canResolve={review.decided}
				resolving={review.busy}
				footnote={review.editingWhole ? "Marking it resolved writes this text to the file." : undefined}
				body={review.editingWhole ? whole : undefined}
			>
				{#snippet toolbar()}
					{#if canEdit}
						<span class="p-c3">Whole file:</span>
						<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("ours")}>Take ours</Button>
						<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("theirs")}>Take theirs</Button>
						<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("both")}>Take both</Button>
						<Button size="sm" variant="ghost" disabled={review.busy} onclick={() => (review.editingWhole ? review.stopEditingWhole() : review.editWhole())}>{review.editingWhole ? "Back to the conflicts" : "Edit result"}</Button>
						<Button size="sm" variant="ghost" disabled={review.busy || review.asked} onclick={ask}>Ask the agent</Button>
					{/if}
				{/snippet}
				{#snippet intro()}
					{#if detail.proposal != null}
						<Banner tone="info">
							Your agent proposed a merged version.
							{#snippet action()}{#if canEdit}<Button size="sm" variant="secondary" onclick={() => review.useProposal()}>Use the proposal</Button>{/if}{/snippet}
						</Banner>
					{:else if review.asked}
						<Banner tone="info">Your agent is writing a merged version in your chat. It shows up here when it is done.</Banner>
					{/if}
				{/snippet}
				{#snippet after()}
					<details class="result" data-conflict-result>
						<summary class="p-c2">The result, as the choices make it{review.decided ? "" : " (undecided conflicts keep the current text)"}</summary>
						<pre class="p-editor">{review.result}</pre>
					</details>
				{/snippet}
			</ThreeWay>
		{:else}
			<ConflictFilePick
				kind={detail.kind === "image" ? "image" : "binary"}
				{name}
				base={detail.hasBase ? { label: "Where both started", url: review.fileUrl("base") } : null}
				ours={{ label: oursName, url: review.fileUrl("ours") }}
				theirs={{ label: theirsName, url: review.fileUrl("theirs") }}
				busy={review.busy}
				canResolve={canEdit}
				onpick={(pick) => review.pick(pick)}
			/>
		{/if}
	</article>
{/if}

{#snippet whole()}
	<label class="whole">
		<span class="p-c3">Result for the whole file</span>
		<span class="p-input"><textarea bind:value={review.wholeText} disabled={!canEdit || review.busy} spellcheck="false" data-conflict-result-text></textarea></span>
	</label>
{/snippet}

<style>
	.waiting {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s4);
		font-size: var(--text-sm);
	}
	.pad {
		padding: var(--s4);
	}
	.conflict {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		min-width: 0;
	}
	.about {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s4) var(--s4) 0;
	}
	.about p {
		margin: 0;
	}
	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px var(--s3);
		min-width: 0;
	}
	.title h2 {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.sides {
		display: flex;
		flex-wrap: wrap;
		gap: var(--s1) var(--s4);
		font-size: var(--text-sm);
	}
	.sides strong {
		color: var(--text);
		font-weight: 500;
	}
	.mono {
		font-family: var(--font-mono);
	}
	.whole {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		font-size: var(--text-sm);
	}
	.whole .p-input {
		height: auto;
		padding: var(--s2);
	}
	.whole textarea {
		width: 100%;
		min-height: 320px;
		resize: vertical;
		font-family: var(--font-mono);
		font-size: var(--text-sm);
	}
	.result {
		border-radius: var(--r-3);
		box-shadow: 0 0 0 1px var(--line);
		background: var(--panel);
	}
	.result summary {
		cursor: pointer;
		padding: var(--s2) var(--s3);
		font-size: var(--text-sm);
	}
	.result pre {
		margin: 0;
		max-height: 360px;
		overflow: auto;
		padding: var(--s2) var(--s3);
		white-space: pre-wrap;
		box-shadow: inset 0 1px 0 var(--line);
	}
</style>
