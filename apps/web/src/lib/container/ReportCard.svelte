<script lang="ts">
	/*
	 * The Report card of a project's page: what the agent wrote up when the work was done (`.yard/report.md`), as it
	 * reads: what changed, pictures of it, what was checked, what a reviewer should look at. A long report is folded
	 * to its start. Its pictures load from the project's own directory and open in a lightbox; a file it names opens
	 * in Files. A closed project keeps its report: its pictures are read from the workspace's archive.
	 * The follow-ups the agent suggests doing next (`## Follow-ups`) are listed under it, each with a checkbox, "New
	 * sub-project" and "Continue here". Picked ones (or Select all) become sub-projects of this project in one go, with
	 * no agent turn: set up on this project's branch and not started. "Continue here" sends them to the project's
	 * agent to do on this branch. A follow-up made into a sub-project links to it, also after a reload (by the item's
	 * text in its instructions). A closed project's follow-ups are entries of the workspace's Feedback: each links to its entry there.
	 * A project closed before that happened by itself has "Add to Feedback" instead, and "New project" opens the work
	 * composer with an item.
	 */
	import { untrack } from "svelte";
	import { reportFollowUps, reportParts, type ReportFollowUp } from "@yard/shared";
	import { Button, ChatMessage, Checkbox, ExportMenu, Icon, ImageLightbox, Card, SelectionBar, Spinner } from "@yard/shared/ui";
	import { chatFilesOf, fileHref } from "#lib/chat/file-links.svelte.ts";
	import { type OpenPictures, imagesAround, openPictures } from "#lib/chat/image-viewer.svelte.ts";
	import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
	import { printMarkdown, saveMarkdown } from "#lib/files/export-markdown.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { FollowUpActions, followUpEntry, followUpText, madeFrom, ProjectReport, type FollowUpWay } from "./project-report.svelte.ts";
	import { reportSrc } from "./report-reader.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		container: ContainerDto;
		/** The workspace's address. */
		base: string;
	}

	let { session, container, base }: Props = $props();

	const closed = $derived(!!container.closedAt);
	// One per project: another project's report never shows while this one's is read. Keyed on the id itself, not the
	// project: the project is a new object on every update while the agent works, and a new report would read again.
	const id = $derived(container.id);
	const report = $derived.by(() => {
		void id;
		return new ProjectReport();
	});
	const at = $derived(container.reportAt);
	$effect(() => {
		const current = report;
		const key = id;
		const written = at;
		untrack(() => void current.load(key, written));
	});

	// The files the report may name. A closed project has none left to open.
	const files = $derived(closed || !session.workspace ? null : chatFilesOf(session.workspace.id, container.slug));
	$effect(() => files?.use());

	const hrefOf = $derived.by(() => {
		const current = files;
		const slug = container.slug;
		if (!current) return undefined;
		return (text: string) => {
			const target = current.resolve(text);
			return target ? fileHref(base, slug, target) : null;
		};
	});
	const srcOf = $derived(reportSrc((path, slug) => session.fileUrl(path, slug), container));

	const parts = $derived.by(() => {
		if (!report.text) return null;
		const { title, body } = reportParts(report.text);
		return { title, ...reportFollowUps(body) };
	});
	/** Bumped when highlighted code for the report becomes available. */
	let highlighted = $state(0); // ui-state: bumped to draw again with the highlighted code
	const html = $derived.by(() => {
		void highlighted;
		return parts ? renderMarkdown(parts.body, { fileHref: hrefOf, workspaceUrl: srcOf }) : "";
	});
	$effect(() => {
		const text = parts?.body;
		if (!text) return;
		let current = true;
		void highlightFences(text).then((fresh) => {
			if (fresh && current) highlighted += 1;
		});
		return () => {
			current = false;
		};
	});

	/** The whole report, follow-ups included: as `.md`, or as a PDF with its pictures. */
	function exportReport(as: "markdown" | "pdf") {
		const text = report.text;
		if (!text) return;
		const name = `${container.title || container.slug} report`;
		if (as === "markdown") saveMarkdown(text, name);
		else void printMarkdown(renderMarkdown(text, { workspaceUrl: srcOf }), name);
	}

	// A long report is folded to its start; whether it is long is measured, not guessed from its length.
	const FOLDED = 420;
	let all = $state(false); // ui-state: the report is unfolded
	let height = $state(0); // ui-state: measured height
	const long = $derived(height > FOLDED + 80);

	let viewer = $state.raw<OpenPictures | null>(null); // ui-state: the pictures open in the lightbox
	function clicked(event: MouseEvent) {
		const picture = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-chat-image]") : null;
		if (!picture || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		const { images, index } = imagesAround(picture);
		viewer = openPictures(images, index);
	}

	const followUps = $derived.by(() => {
		void id;
		return new FollowUpActions();
	});
	const canAct = $derived(session.canEdit);
	function followUp(item: ReportFollowUp, way: FollowUpWay) {
		if (closed) {
			session.work?.start({ mode: "work", specFirst: true, text: followUpText(item) });
			return;
		}
		void followUps.run(item, way, async (text) => {
			const sent = await session.askProject(container.slug, text);
			if (!sent) session.toast("The project's agent could not be asked.", "error");
			return sent;
		});
	}
	/** A closed project's follow-ups that are not in the workspace's Feedback yet: it was closed before they went there by themselves. */
	const missing = $derived(closed && !!parts?.items.length && parts.items.every((item) => !followUpEntry(report.followUps, item)));
	async function addToFeedback() {
		if (await report.addToFeedback(container.id)) session.toast("Added to Feedback");
		else session.toast("The follow-ups could not be added to Feedback.", "error");
	}
	const entryHref = (entryId: string) => `${base}/feedback?entry=${encodeURIComponent(entryId)}`;

	const SENT: Record<FollowUpWay, string> = { project: "Sent: the agent is starting it as a new project.", continue: "Sent: the agent is continuing it on this branch." };

	/** The project's open sub-projects: a follow-up made into one links to it. */
	const children = $derived(session.containerState?.childrenOf(container.id) ?? []);
	/** The follow-ups that can still be picked: not made into a sub-project, not sent to the agent. */
	const pickable = $derived(closed || !canAct || !parts ? [] : parts.items.filter((item) => !madeFrom(children, item) && !followUps.sent[item.title]));
	const pickedItems = $derived(pickable.filter((item) => followUps.picked.includes(item.title)));
	const allPicked = $derived(pickable.length > 0 && pickedItems.length === pickable.length);
	async function createSubProjects(items: ReportFollowUp[]) {
		const store = session.containerState;
		if (!store) return;
		const made = await followUps.createSubProjects(items, (bodies) => store.createChildren(container.id, bodies));
		if (made) session.toast(made === 1 ? "Sub-project created. It starts when someone opens it." : `${made} sub-projects created. None of them starts until someone opens it.`);
		else session.toast(store.error ? `The sub-projects could not be created: ${store.error}` : "The sub-projects could not be created.", "error");
	}
	function continueHere(items: ReportFollowUp[]) {
		void followUps.continueAll(items, async (text) => {
			const sent = await session.askProject(container.slug, text);
			if (!sent) session.toast("The project's agent could not be asked.", "error");
			return sent;
		});
	}

	const LINK = "min-h-6 self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11";
</script>

{#if container.reportAt}
	<Card page title="Report" id="report" data={{ "data-project-card": "report", "data-report-state": parts ? "read" : report.failed ? "error" : "loading" }}>
		{#snippet actions()}<span title={new Date(container.reportAt!).toLocaleString()}>Written by the agent {relativeTime(container.reportAt!)}</span>{#if parts}<ExportMenu onmarkdown={() => exportReport("markdown")} onpdf={() => exportReport("pdf")} />{/if}{/snippet}
		{#if parts}
			{#if parts.title}<h3 class="m-0 text-h3 font-bold text-fg [overflow-wrap:anywhere]" data-report-title>{parts.title}</h3>{/if}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -- the pictures inside are links: the keyboard follows them -->
			<div class={["relative min-w-0", long && !all && "overflow-hidden"]} style={long && !all ? `max-height:${FOLDED}px` : undefined} data-report-folded={long && !all ? "true" : "false"} onclick={clicked}>
				<div class="min-w-0 max-w-[80ch]" bind:clientHeight={height} data-chat-message data-report-body><ChatMessage role="assistant" {html} /></div>
				{#if long && !all}<div class="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-(--panel) to-transparent" aria-hidden="true"></div>{/if}
			</div>
			{#if long}<button type="button" class={LINK} aria-expanded={all} data-report-more onclick={() => (all = !all)}>{all ? "Show less" : "Show all of the report"}</button>{/if}
			{#if parts.items.length}
				<section class="flex min-w-0 max-w-[80ch] flex-col gap-2 border-t border-line pt-3" aria-labelledby="report-follow-ups" data-report-follow-ups>
					<div class="flex items-center gap-3">
						<h4 id="report-follow-ups" class="m-0 min-w-0 flex-1 text-(length:--text-md)/(--lh) font-bold text-fg">Follow-ups</h4>
						{#if pickable.length > 1}
							<span class="flex items-center gap-1 text-(length:--text-sm)/(--lh) text-fg" data-report-follow-ups-all>
								<Checkbox checked={allPicked} mixed={!allPicked && pickedItems.length > 0} label="Select all follow-ups" onchange={() => followUps.toggleAll(pickable.map((item) => item.title))} />
								<span aria-hidden="true">Select all</span>
							</span>
						{/if}
					</div>
					{#if closed}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{missing ? "More the agent can do, left out of this project. Add them to the workspace's Feedback to work through them there." : "More the agent can do, left out of this project. They are in the workspace's Feedback, linked back to this project."}</p>
						{#if missing && canAct}<span class="self-start" data-report-add-to-feedback><Button size="sm" variant="secondary" loading={report.adding} onclick={() => void addToFeedback()}>Add to Feedback</Button></span>{/if}
					{:else}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">More the agent can do. Pick the ones to make into sub-projects of this project: they are set up as drafts on this project's branch, and no agent starts until someone opens one. Or have the agent continue them on this branch. When the project closes, follow-ups left here move to Feedback.</p>
					{/if}
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each parts.items as item, n (n)}
							{@const sent = followUps.sent[item.title]}
							{@const entry = closed ? followUpEntry(report.followUps, item) : null}
							{@const made = closed ? null : madeFrom(children, item)}
							{@const canPick = pickable.includes(item)}
							{@const isPicked = canPick && followUps.picked.includes(item.title)}
							<li class={["flex gap-3 rounded-(--r-2) border p-3", isPicked ? "border-accent-text bg-accent-subtle" : "border-line"]} data-report-follow-up={item.title} data-picked={isPicked ? "" : undefined}>
								{#if canPick}<span class="-m-1 flex flex-none self-start"><Checkbox checked={isPicked} label={`Pick ${item.title}`} onchange={(on) => followUps.toggle(item.title, on)} /></span>{/if}
								<div class="flex min-w-0 flex-1 flex-col gap-2">
								<div class="flex min-w-0 flex-col gap-1">
									<span class="text-(length:--text-md)/(--lh) font-semibold text-fg [overflow-wrap:anywhere]">{item.title}</span>
									{#if item.detail !== item.title}<span class="text-(length:--text-sm)/(--lh) text-(--text-2) [overflow-wrap:anywhere]">{#each item.detail.split(/(`[^`\n]+`)/) as piece, i (i)}{#if piece.length > 2 && piece.startsWith("`") && piece.endsWith("`")}<code class="font-mono">{piece.slice(1, -1)}</code>{:else}{piece}{/if}{/each}</span>{/if}
								</div>
								{#if entry}
									<a class="self-start text-(length:--text-sm)/(--lh) text-accent-text no-underline hover:underline" href={entryHref(entry.entryId)} data-report-follow-up-entry={entry.entryId}>In Feedback</a>
								{:else if made}
									<a class="inline-flex items-center gap-1 self-start text-(length:--text-sm)/(--lh) text-accent-text no-underline hover:underline" href={session.containerHref(made.slug)} data-report-follow-up-project={made.slug}><Icon name="layers" size={14} class="flex-none" />Sub-project: {made.title}</a>
								{:else if sent}
									<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" role="status" data-report-follow-up-sent={sent}>{SENT[sent]}</p>
								{:else if canAct}
									<div class="flex flex-wrap gap-2">
										{#if closed}
											<Button size="sm" loading={followUps.pending === item.title} disabled={!!followUps.pending} title="Write a new project from this follow-up" onclick={() => followUp(item, "project")}>New project</Button>
										{:else}
											<Button size="sm" disabled={followUps.creating || !!followUps.pending} title="A sub-project of this project, on its branch, not started" onclick={() => void createSubProjects([item])} data-report-follow-up-create>New sub-project</Button>
											<Button size="sm" variant="ghost" disabled={!!followUps.pending || followUps.creating} title="The agent does it on this project's branch" onclick={() => followUp(item, "continue")}>Continue here</Button>
										{/if}
									</div>
								{/if}
								</div>
							</li>
						{/each}
					</ul>
					{#if pickedItems.length}
						<SelectionBar
							count={pickedItems.length}
							text={`${pickedItems.length === 1 ? "1 follow-up" : `${pickedItems.length} follow-ups`} picked`}
							label="Picked follow-ups"
							variant="row"
							running={followUps.creating ? "create" : followUps.pending ? "continue" : null}
							actions={[
								{ id: "create", label: `Create ${pickedItems.length === 1 ? "1 sub-project" : `${pickedItems.length} sub-projects`}`, icon: "layers", data: { "data-report-create-sub-projects": String(pickedItems.length) } },
								{ id: "continue", label: pickedItems.length === 1 ? "Continue here" : `Continue all ${pickedItems.length} here`, icon: "message-square" },
							]}
							onaction={(id) => (id === "create" ? void createSubProjects(pickedItems) : continueHere(pickedItems))}
							onclear={() => (followUps.picked = [])}
						/>
					{/if}
				</section>
			{/if}
			{#if closed}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The project is finished: the files the report names are in the workspace's archive.</p>{/if}
		{:else if report.failed}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)" data-report-error>The report cannot be read right now.</p>
		{:else}
			<p class="m-0 flex items-center gap-2 text-(length:--text-md)/(--lh) text-(--text-2)" role="status"><Spinner size={14} />Reading the report.</p>
		{/if}
	</Card>
	{#if viewer}
		<ImageLightbox images={viewer.images} index={viewer.index} comment="" onindex={(i) => viewer && (viewer = { ...viewer, index: i })} onclose={() => (viewer = null)} onopen={() => (viewer = null)} />
	{/if}
{/if}
