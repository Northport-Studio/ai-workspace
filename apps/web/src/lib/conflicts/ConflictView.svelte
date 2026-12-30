<script lang="ts">
	/*
	 * One conflict under review. Text is settled clash by clash (each shows what
	 * either side removed and added against where both started), with the
	 * merged result below; pictures and other files are settled whole. What it
	 * does lives in `ConflictReview`; this lays it out.
	 */
	import { Banner, Button, ConflictContext, ConflictFilePick, ConflictHunk, Spinner, type DiffLine, type HunkPick } from "@yard/shared/ui";
	import { lineDiff, type DiffLine as MergeLine } from "@yard/shared/merge";
	import { sideName, type ConflictReview } from "./review.svelte.ts";

	interface Props {
		review: ConflictReview;
		/** Editors settle conflicts; viewers only look. */
		canEdit: boolean;
		/** "Ask the agent" was pressed and the request went out: the chat it went to can be shown. */
		onasked?: (chatId: string) => void;
	}

	let { review, canEdit, onasked }: Props = $props();

	const detail = $derived(review.detail);
	const name = $derived(detail ? (detail.title ?? detail.path.split("/").pop() ?? detail.path) : "");
	const oursName = $derived(detail ? sideName(detail.ours) : "");
	const theirsName = $derived(detail ? sideName(detail.theirs) : "");
	const where = $derived(detail?.container ? `in project ${detail.container}` : "in the workspace");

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

	const toLines = (lines: MergeLine[]): DiffLine[] => lines.map((line) => ({ type: line.op === "keep" ? "ctx" : line.op, text: line.text.replace(/\n$/, "") }));
	const pickOf = (index: number): HunkPick => {
		const choice = review.choices[index];
		return choice === null || choice === undefined ? null : typeof choice === "string" ? choice : "custom";
	};
	const textOf = (index: number): string => {
		const choice = review.choices[index];
		return typeof choice === "object" && choice ? choice.text : "";
	};
	const counts = (base: string[], lines: string[]) => {
		const diff = lineDiff(base, lines);
		return { added: diff.filter((l) => l.op === "add").length, removed: diff.filter((l) => l.op === "del").length };
	};

	async function ask() {
		const chatId = await review.askAgent();
		if (chatId) onasked?.(chatId);
	}
</script>

{#if review.loading && !detail}
	<div class="flex items-center gap-[8px] p-[16px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading both versions…</div>
{:else if !detail}
	<div class="p-[16px]"><Banner tone="red">{review.error ?? "This conflict could not be read."}</Banner></div>
{:else}
	<article class="flex min-w-0 flex-col gap-[14px]" data-conflict={detail.id} data-conflict-kind={detail.kind}>
		<header class="flex flex-col gap-[6px]">
			<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[2px]">
				<h2 class="m-0 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg">{name}</h2>
				<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="font-mono">{detail.path}</span>, {where}</span>
			</div>
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{story} Both versions are kept until someone decides.</p>
			<div class="flex flex-wrap gap-x-[16px] gap-y-[4px] text-(length:--text-sm)/(--lh) text-(--text-2)">
				<span><span class="font-medium text-fg">Current:</span> {oursName}, in the file now</span>
				<span><span class="font-medium text-fg">Incoming:</span> {theirsName}</span>
			</div>
		</header>

		{#if review.error}<Banner tone="red">{review.error}</Banner>{/if}

		{#if detail.kind === "text" && detail.text}
			{#if detail.proposal != null}
				<Banner tone="info">
					Your agent proposed a merged version.
					{#snippet action()}{#if canEdit}<Button size="sm" variant="secondary" onclick={() => review.useProposal()}>Use the proposal</Button>{/if}{/snippet}
				</Banner>
			{:else if review.asked}
				<Banner tone="info">Your agent is writing a merged version in your chat. It shows up here when it is done.</Banner>
			{/if}

			{#if canEdit}
				<div class="flex flex-wrap items-center gap-[6px]" data-conflict-actions>
					<span class="mr-[4px] text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Whole file:</span>
					<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("ours")}>Keep current</Button>
					<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("theirs")}>Keep incoming</Button>
					<Button size="sm" variant="secondary" disabled={review.busy} onclick={() => review.chooseAll("both")}>Keep both</Button>
					<Button size="sm" variant="ghost" disabled={review.busy} onclick={() => (review.editingWhole ? review.stopEditingWhole() : review.editWhole())}>{review.editingWhole ? "Back to the conflicts" : "Edit result"}</Button>
					<span class="flex-1"></span>
					<Button size="sm" variant="ghost" disabled={review.busy || review.asked} onclick={ask}>Ask the agent</Button>
				</div>
			{/if}

			{#if review.editingWhole}
				<label class="flex flex-col gap-[6px]">
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Result for the whole file</span>
					<textarea
						class="min-h-[320px] w-full resize-y rounded-(--r-3) border border-line-strong bg-bg px-[12px] py-[10px] font-mono text-(length:--text-sm)/(--lh) text-fg outline-none focus:border-accent-text"
						bind:value={review.wholeText}
						disabled={!canEdit || review.busy}
						spellcheck="false"
						data-conflict-result-text
					></textarea>
				</label>
			{:else}
				<div class="flex flex-col gap-[8px]" data-conflict-hunks>
					{#each review.hunks as hunk, i (i)}
						{#if hunk.kind === "conflict"}
							<ConflictHunk
								number={hunk.index + 1}
								total={review.conflictCount}
								ours={{ label: oursName, lines: toLines(hunk.oursDiff) }}
								theirs={{ label: theirsName, lines: toLines(hunk.theirsDiff) }}
								pick={pickOf(hunk.index)}
								text={textOf(hunk.index)}
								editing={review.editing === hunk.index}
								disabled={!canEdit || review.busy}
								onpick={(pick) => review.choose(hunk.index, pick)}
								onedit={() => review.edit(hunk.index)}
								ontext={(text) => review.setText(hunk.index, text)}
							/>
						{:else if hunk.kind === "merged"}
							<ConflictContext kind="merged" lines={hunk.lines} from={hunk.side === "both" ? "both sides alike" : hunk.side === "ours" ? oursName : theirsName} {...counts(hunk.base, hunk.lines)} />
						{:else if hunk.lines.some((line) => line.trim())}
							<ConflictContext kind="same" lines={hunk.lines} />
						{/if}
					{/each}
				</div>

				<details class="rounded-(--r-3) border border-line bg-(--panel)" data-conflict-result>
					<summary class="cursor-pointer px-[12px] py-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">The result, as the choices make it{review.decided ? "" : " (undecided conflicts keep the current text)"}</summary>
					<pre class="m-0 max-h-[360px] overflow-auto border-t border-line bg-bg-subtle px-[12px] py-[10px] font-mono text-(length:--text-sm)/(--lh) text-fg whitespace-pre-wrap">{review.result}</pre>
				</details>
			{/if}

			{#if canEdit}
				<div class="sticky bottom-0 flex flex-wrap items-center gap-[10px] border-t border-line bg-bg py-[10px]" data-conflict-save>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{review.editingWhole ? "Saving writes this text to the file." : `${review.decidedCount} of ${review.conflictCount} decided`}</span>
					<span class="flex-1"></span>
					<Button variant="primary" size="sm" disabled={!review.decided} loading={review.busy} onclick={() => review.resolveText()}>Save result</Button>
				</div>
			{/if}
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
