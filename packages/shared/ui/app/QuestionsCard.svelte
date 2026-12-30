<script lang="ts" module>
	export interface Question {
		id: string;
		question: string;
		/** `choice` picks one option, `multi` any number, `text` is free text. */
		type: "choice" | "multi" | "text";
		options?: string[];
		/** Pictures of options, by option value: a question with any is drawn as a grid of cards. */
		media?: QuestionOptionMedia[];
		/** The option the agent recommends, selected first and marked with its reason (`why`). */
		recommended?: string;
		why?: string;
		/** Things worth reading to understand the trade-off. */
		links?: { label: string; url: string }[];
		/** "Question 4 of 7 in Scale", or the area alone. */
		area?: string;
		progress?: string;
	}

	export interface QuestionOptionMedia {
		option: string;
		/** `image` (raster) and `svg` are drawn as an image; `html` in a frame without scripts or an origin. */
		kind: "image" | "svg" | "html";
		path: string;
	}

	/** What an option's picture is ready as: an image address, a self-contained page for a sandboxed frame, or why there is none. */
	export type OptionPicture = { status: "image"; src: string } | { status: "page"; html: string } | { status: "loading" } | { status: "unavailable"; reason: string };

	export type QuestionAnswer = string | string[];
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import { cx } from "../cx.ts";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Modal from "../Modal.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import QuestionOption from "./QuestionOption.svelte";
	import Spinner from "../Spinner.svelte";
	import Composer from "./Composer.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		questions: Question[];
		answers: Record<string, QuestionAnswer>;
		/** Free text sent after the answers: whatever the questions did not cover. */
		note?: string;
		/** Already submitted: render a compact read-only summary. */
		answered: boolean;
		busy?: boolean;
		onanswer: (id: string, value: QuestionAnswer) => void;
		onnote?: (value: string) => void;
		onsubmit: () => void;
		/** What an option's picture is ready as. Without it, options are text rows even when they have pictures. */
		picture?: (media: QuestionOptionMedia) => OptionPicture;
		/** "Decide for me": the agent takes its recommendation for every question that has one. Shown when one has. */
		ondecide?: () => void;
		/** What is attached to a question, by its id (the note's under `*`). Left out, nothing can be attached. */
		attached?: Record<string, { id: string; label: string }[]>;
		onattachfiles?: (question: string, files: File[]) => void;
		/** Something else was dragged onto a question: a doc, a file, a sidebar row. */
		ondropref?: (question: string, data: DataTransfer) => void;
		onremoveattached?: (question: string, id: string) => void;
	}

	let { questions, answers, note = "", answered, busy = false, onanswer, onnote, onsubmit, picture, ondecide, attached, onattachfiles, ondropref, onremoveattached }: Props = $props();

	/** The question something is being dragged over, for its dashed outline. */
	let dropOn = $state<string | null>(null);
	const canAttach = $derived(!!onattachfiles && !answered);
	function dropAttach(event: DragEvent, id: string) {
		event.preventDefault();
		event.stopPropagation();
		dropOn = null;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) onattachfiles?.(id, files);
		else if (event.dataTransfer) ondropref?.(id, event.dataTransfer);
	}
	function pickFiles(event: Event & { currentTarget: HTMLInputElement }, id: string) {
		const files = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (files.length) onattachfiles?.(id, files);
	}
	const uid = $props.id();

	/** A page preview is laid out at this size and scaled down into its card. */
	const PAGE_WIDTH = 1280;
	const PAGE_HEIGHT = 800;
	/*
	 * Previews are the agent's (or whatever it copied): no `allow-scripts`, no `allow-same-origin`, nothing else.
	 * The page itself carries a Content-Security-Policy that loads nothing from the network.
	 */
	const SANDBOX = "";

	/** The option whose picture is shown large. */
	let enlarged = $state<{ question: Question; media: QuestionOptionMedia } | null>(null);
	/** How wide each card's picture is, by `question id + option`: a page preview is scaled to it. */
	let frameWidths = $state<Record<string, number>>({});

	const mediaOf = (q: Question, option: string) => q.media?.find((m) => m.option === option);
	const gallery = (q: Question) => !!picture && (q.type === "choice" || q.type === "multi") && (q.media?.length ?? 0) > 0;

	function picked(id: string): string[] {
		const value = answers[id];
		return Array.isArray(value) ? value : [];
	}

	function text(id: string): string {
		const value = answers[id];
		return Array.isArray(value) ? value.join(", ") : (value ?? "");
	}

	function toggle(id: string, option: string) {
		const current = picked(id);
		onanswer(id, current.includes(option) ? current.filter((o) => o !== option) : [...current, option]);
	}

	/** Arrow keys move the choice, as in a native radio group. */
	function choiceKeydown(event: KeyboardEvent & { currentTarget: HTMLElement }, q: Question) {
		const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
		const options = q.options ?? [];
		// Only from an option: the enlarge button on a card keeps its own keys.
		if (step === 0 || options.length === 0 || (event.target as HTMLElement).getAttribute("role") !== "radio") return;
		event.preventDefault();
		const next = (Math.max(0, options.indexOf(text(q.id))) + step + options.length) % options.length;
		onanswer(q.id, options[next]!);
		event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")[next]?.focus();
	}

	// The recommended option starts selected, so taking it is one press of Submit.
	$effect(() => {
		if (answered) return;
		for (const q of questions) if (q.type === "choice" && q.recommended && !text(q.id)) onanswer(q.id, q.recommended);
	});
	const recommends = $derived(questions.some((q) => !!q.recommended));

	const anyAnswered = $derived(questions.some((q) => text(q.id).trim().length > 0) || note.trim().length > 0);

</script>

{#if answered}
	<div class="flex flex-col gap-[8px] p-card p-[12px]">
		<span class="flex items-center gap-2 text-(length:--text-md)/(--lh) font-semibold text-fg"><Icon name="circle-check" size={16} class="flex-none text-ok-text" />Input sent to the agent</span>
		{#each questions as q (q.id)}
			<div class="flex flex-col gap-[1px]">
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{q.question}</span>
				<span class="break-words text-(length:--text-md)/(--lh) text-fg">{text(q.id) || "None"}</span>
			</div>
		{/each}
		{#if note.trim()}
			<div class="flex flex-col gap-[1px]" data-questions-note>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Anything else</span>
				<span class="whitespace-pre-wrap break-words text-(length:--text-md)/(--lh) text-fg">{note.trim()}</span>
			</div>
		{/if}
	</div>
{:else}
	<!-- A question waiting is yellow, like every "needs input"; its choices keep their own surfaces. -->
	<div class="flex flex-col gap-3 rounded-(--r-3) border border-warn bg-warn-bg p-3" data-questions-pending>
		<span class="flex items-center gap-2 text-(length:--text-md)/(--lh) font-bold text-fg">
			<Icon name="message-circle-question" size={16} class="flex-none" />The agent needs input
		</span>
		{#each questions as q (q.id)}
			<div class="flex flex-col gap-[6px]">
				{#if q.progress || q.area}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-question-progress>{q.progress ?? q.area}</span>{/if}
				<span id="{uid}-{q.id}" class={cx("text-(length:--text-md)/(--lh) text-fg", q.recommended && "font-semibold")}>{q.question}</span>
				{#if q.links?.length}
					<span class="flex flex-wrap gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)" data-question-links>
						<span class="text-(--text-2)">Read:</span>
						{#each q.links as link (link.url)}
							<a href={link.url} target="_blank" rel="noreferrer noopener" class="text-accent-text underline underline-offset-2">{link.label}</a>
						{/each}
					</span>
				{/if}
				{#if gallery(q)}
					{@const multi = q.type === "multi"}
					<div
						role={multi ? "group" : "radiogroup"}
						tabindex="-1"
						aria-labelledby="{uid}-{q.id}"
						class="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2"
						data-question-gallery
						onkeydown={multi ? undefined : (e) => choiceKeydown(e, q)}
					>
						{#each q.options ?? [] as option, i (option)}
							{@const on = multi ? picked(q.id).includes(option) : answers[q.id] === option}
							{@const media = mediaOf(q, option)}
							<div class={cx("relative flex flex-col overflow-hidden rounded-(--r-2) border transition-colors duration-150", on ? "border-accent-text" : "border-line hover:border-line-strong")} data-question-option={option}>
								<div class="relative aspect-[16/10] overflow-hidden border-b border-line bg-bg">
									{#if media}
										{@render pictureOf(media, option, `${q.id}\n${option}`)}
									{:else}
										<span class="grid h-full place-items-center text-(--text-2)"><Icon name="image" size={20} /></span>
									{/if}
								</div>
								<div class="flex min-h-8 items-center gap-2 px-2 py-1.5 text-(length:--text-md)/(--lh) text-fg">
									{#if multi}
										<span class={cx("box-border grid h-[14px] w-[14px] flex-none place-items-center rounded-(--r-2) border-[1.5px]", on ? "border-accent-text bg-accent-text text-bg" : "border-(--text-3) bg-(--panel)")}>
											{#if on}<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>{/if}
										</span>
									{:else}
										<span class={cx("grid h-[14px] w-[14px] flex-none place-items-center rounded-full border-[1.5px]", on ? "border-accent-text" : "border-line-strong")}>
											{#if on}<span class="h-[6px] w-[6px] rounded-full bg-accent-text"></span>{/if}
										</span>
									{/if}
									<span class="min-w-0 flex-1 break-words">{option}</span>
								</div>
								<!-- The whole card chooses; it lies over the picture, so a frame never takes the click. -->
								<button
									type="button"
									role={multi ? "checkbox" : "radio"}
									aria-checked={on}
									aria-label={option}
									tabindex={multi || on || (!text(q.id) && i === 0) ? 0 : -1}
									disabled={busy}
									onclick={() => (multi ? toggle(q.id, option) : onanswer(q.id, option))}
									class="absolute inset-0 cursor-pointer rounded-(--r-2) border-none bg-transparent p-0 hover:bg-(--hover)/30 disabled:cursor-default"
								></button>
								{#if media}
									<span class="absolute right-1 top-1 rounded-(--r-2) bg-(--panel)/90" data-question-enlarge>
										<IconButton label="Enlarge" size={28} onclick={() => (enlarged = { question: q, media })}><Icon name="maximize-2" size={14} /></IconButton>
									</span>
								{/if}
							</div>
						{/each}
					</div>
				{:else if q.type === "choice"}
					<div role="radiogroup" tabindex="-1" aria-labelledby="{uid}-{q.id}" class="flex flex-col gap-[2px]" onkeydown={(e) => choiceKeydown(e, q)}>
						{#each q.options ?? [] as option, i (option)}
							{@const on = answers[q.id] === option}
							<QuestionOption label={option} checked={on} framed={!!q.recommended} recommended={q.recommended === option} reason={q.recommended === option ? q.why : undefined} tabindex={on || (!text(q.id) && i === 0) ? 0 : -1} disabled={busy} onclick={() => onanswer(q.id, option)} />
						{/each}
					</div>
				{:else if q.type === "multi"}
					<div role="group" aria-labelledby="{uid}-{q.id}" class="flex flex-col gap-[2px]">
						{#each q.options ?? [] as option (option)}
							<label class="flex min-h-8 cursor-pointer items-center gap-2 rounded-(--r-2) px-1.5 py-1 text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover)">
								<Checkbox checked={picked(q.id).includes(option)} size={14} label={option} disabled={busy} onchange={() => toggle(q.id, option)} />
								<span class="min-w-0 flex-1">{option}</span>
							</label>
						{/each}
					</div>
				{:else}
					<TextField size="sm" value={text(q.id)} placeholder="Type your answer" disabled={busy} oninput={(v) => onanswer(q.id, v)} onenter={() => anyAnswered && onsubmit()} />
				{/if}
				{#if canAttach}{@render attachRow(q.id)}{/if}
			</div>
		{/each}
		<div data-questions-note>
			{#if canAttach && (attached?.["*"]?.length ?? 0) > 0}{@render attachRow("*")}{/if}
			<Composer variant="question" value={note} rows={2} placeholder="Anything to add? Type, upload, or drag anything here." disabled={busy} canSend={anyAnswered && !busy} onfiles={canAttach ? (files) => onattachfiles?.("*", files) : undefined} accepts={canAttach && ondropref ? () => true : undefined} ondropdata={canAttach ? (data) => ondropref?.("*", data) : undefined} oninput={(v) => onnote?.(v)} onsend={onsubmit} />
		</div>
		<div class="flex justify-end gap-2">
			{#if recommends && ondecide}
				<span data-questions-decide><Button variant="ghost" size="lg" disabled={busy} onclick={ondecide}>Decide for me</Button></span>
			{/if}
			<!-- In the chat, which floats over pages with their own lichen button: bordered, 44px. -->
			<Button variant="secondary" size="lg" loading={busy} disabled={!anyAnswered} onclick={onsubmit}>Submit</Button>
		</div>
	</div>
{/if}

<!-- A question's own files and what was dragged onto it: a row that takes a drop, a paperclip and a chip for each. -->
{#snippet attachRow(id: string)}
	<div
		role="group"
		aria-label="Attach to this question"
		class={cx("mt-1.5 flex min-h-8 flex-wrap items-center gap-1.5 rounded-(--r-2) border border-dashed px-1", dropOn === id ? "border-accent bg-accent-subtle" : "border-transparent")}
		data-question-attach={id}
		ondragover={(event) => {
			event.preventDefault();
			event.stopPropagation();
			dropOn = id;
		}}
		ondragleave={() => (dropOn = null)}
		ondrop={(event) => dropAttach(event, id)}
	>
		<label class="inline-grid size-8 flex-none cursor-pointer place-items-center rounded-(--r-2) text-(--text-2) hover:bg-(--hover) hover:text-fg" title="Attach a file, or drag anything here">
			<Icon name="paperclip" size={16} /><span class="sr-only">Attach to this question</span>
			<input type="file" multiple class="hidden" data-question-picker={id} onchange={(event) => pickFiles(event, id)} />
		</label>
		{#each attached?.[id] ?? [] as item (item.id)}
			<span class="inline-flex h-7 max-w-full items-center gap-1 rounded-(--r-2) border border-line bg-bg pl-2 pr-0.5 text-(length:--text-sm)/(--lh) text-fg" data-question-attached={item.label}>
				<span class="min-w-0 truncate">{item.label}</span>
				<button type="button" aria-label="Remove {item.label}" class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" onclick={() => onremoveattached?.(id, item.id)}><Icon name="x" size={12} /></button>
			</span>
		{/each}
	</div>
{/snippet}

<!-- `card` names the card the picture is in; null draws it large, in the dialog. -->
{#snippet pictureOf(media: QuestionOptionMedia, option: string, card: string | null)}
	{@const large = card === null}
	{@const shown = picture?.(media) ?? { status: "unavailable", reason: "" }}
	{#if shown.status === "image"}
		<img src={shown.src} alt={option} loading="lazy" draggable="false" class={cx("block w-full object-contain", large ? "max-h-[70vh]" : "h-full")} />
	{:else if shown.status === "page"}
		{#if large}
			<iframe srcdoc={shown.html} title={option} sandbox={SANDBOX} referrerpolicy="no-referrer" class="block h-[70vh] w-full border-0 bg-white"></iframe>
		{:else}
			{@render scaledPage(shown.html, option, card!)}
		{/if}
	{:else if shown.status === "loading"}
		<span class="grid h-full place-items-center"><Spinner size={16} /></span>
	{:else}
		<span class="grid h-full place-items-center p-2 text-center text-(length:--text-sm)/(--lh) text-(--text-2)" title={media.path}>{shown.reason || "No preview"}</span>
	{/if}
{/snippet}

{#snippet scaledPage(html: string, option: string, card: string)}
	<div class="absolute inset-0" bind:clientWidth={frameWidths[card]}>
		<iframe
			srcdoc={html}
			title={option}
			sandbox={SANDBOX}
			referrerpolicy="no-referrer"
			loading="lazy"
			tabindex="-1"
			inert
			class="pointer-events-none origin-top-left border-0 bg-white"
			style="width:{PAGE_WIDTH}px;height:{PAGE_HEIGHT}px;transform:scale({(frameWidths[card] ?? 0) / PAGE_WIDTH})"
		></iframe>
	</div>
{/snippet}

{#if enlarged}
	{@const { question: q, media } = enlarged}
	{@const on = q.type === "multi" ? picked(q.id).includes(media.option) : answers[q.id] === media.option}
	<Modal width={960} label={media.option} onclose={() => (enlarged = null)} data-question-preview={media.kind}>
		<DialogHeader title={media.option} description={media.path} />
		<div class="px-5 pb-3">
			<div class="overflow-hidden rounded-(--r-2) border border-line bg-bg">{@render pictureOf(media, media.option, null)}</div>
		</div>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (enlarged = null)}>Close</Button>
			{#if !answered}
				<Button
					variant="secondary"
					disabled={busy}
					onclick={() => {
						if (q.type === "multi") toggle(q.id, media.option);
						else onanswer(q.id, media.option);
						enlarged = null;
					}}>{q.type === "multi" ? (on ? "Remove from choice" : "Add to choice") : on ? "Chosen" : "Choose this"}</Button
				>
			{/if}
		</DialogFooter>
	</Modal>
{/if}
