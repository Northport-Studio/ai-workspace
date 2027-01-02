<script lang="ts">
	/*
	 * A prototype's page (A45, round-3 `files-open`): `/[org]/[scope]/prototypes/<name>` shows a round of a prototype
	 * in the object frame (`ObjectPage`): where it is, View / Raw (⌥R), the comments toggle, the round and ⋯. The view
	 * is a viewer: the screen looked at on its stage (pan, zoom, pins and areas), one row of controls, and the round's
	 * items as a strip. Beside it, the round's comments, the rounds with what each changed, and the details, over
	 * Refine and Implement. ← and → go through the items, C is Comment mode. `?screen=<id>` and `?round=<n>` say what
	 * is looked at and follow it; `?comment=<id>` opens that comment where it is.
	 */
	import { onDestroy, untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { CommentComposer, EmptyState, Segmented, Select } from "@yard/shared/ui";
	import ObjectPage from "#lib/objects/ObjectPage.svelte";
	import { objectCrumbs, type ObjectMenuId } from "#lib/objects/object-page.svelte.ts";
	import { httpRawIO } from "#lib/objects/raw-api.ts";
	import { RawEditState } from "#lib/objects/raw.svelte.ts";
	import ItemStrip from "#lib/prototypes/ItemStrip.svelte";
	import ProtoAgentPanel from "#lib/prototypes/ProtoAgentPanel.svelte";
	import ProtoComments from "#lib/prototypes/ProtoComments.svelte";
	import ProtoInspector from "#lib/prototypes/ProtoInspector.svelte";
	import ProtoRounds from "#lib/prototypes/ProtoRounds.svelte";
	import Stage from "#lib/prototypes/Stage.svelte";
	import StageBar from "#lib/prototypes/StageBar.svelte";
	import { insideText } from "#lib/prototypes/proto-details.ts";
	import { ProtoDetails } from "#lib/prototypes/proto-details.svelte.ts";
	import { PLACED, ProtoReview, type ProtoNote, type ReviewTab } from "#lib/prototypes/proto-review.svelte.ts";
	import { prototypesApi } from "#lib/prototypes/client.ts";
	import { ZOOM_STEP } from "#lib/prototypes/stage-view.svelte.ts";
	import { trashPrototype } from "#lib/prototypes/trash.ts";
	import { clipName, PrototypeOpen, ViewerState } from "#lib/prototypes/viewer.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { filesApi } from "#lib/files/client.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { itemHref } from "#lib/items/format.ts";
	import { BacklinkList } from "#lib/shell/chip/backlinks.svelte.ts";
	import { objectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { getNameTab } from "#lib/shell/panes/open-page.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	/** More rounds than this are picked from a list. */
	const ROUND_TABS = 4;
	/** How often the manifest is read again while the page is in front. */
	const LOOK_MS = 15_000;

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const key = $derived(page.params.proto ?? "");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const open = new PrototypeOpen(prototypesApi);
	const viewer = new ViewerState(() => open.media);
	const review = new ProtoReview(viewer, () => viewer.manifest);
	const raw = new RawEditState(httpRawIO, () => "proto");
	const details = new ProtoDetails({ tree: httpRawIO.tree, copies: filesApi.copies });
	const objectsCache = objectCache();
	const backlinks = new BacklinkList({ cache: objectsCache });
	const comments = review.comments;
	const phone = $derived(viewport.phone);
	/** The bundle, when it is one (not a prototype made before them): Raw, Details, Show in Files. */
	const bundle = $derived(open.opened?.source === "bundle" ? open.opened.object : null);

	let asideOpen = $state(true); // ui-state: the column beside the stage is open
	let moving = $state(false); // ui-state: Space is held, a drag moves the screen
	let root = $state<HTMLElement | null>(null); // ui-state: the viewer's element, for full screen and its keys

	$effect(() => {
		if (org.org?.id) void untrack(() => scopes.load());
	});
	$effect(() => {
		const [id, name] = [project?.id, key];
		if (!id) return;
		untrack(() => {
			viewer.clear();
			void open.load(id, name);
		});
	});

	// ── What the address says, and what it is told ──
	/** What this page last wrote to the address: that change is not one to follow. */
	let written = "";
	const asked = $derived({ round: Number(page.url.searchParams.get("round")) || null, item: page.url.searchParams.get("screen") });
	const placeOf = (round: number | null | undefined, item: string | null | undefined) => `${round ?? ""}/${item ?? ""}`;
	$effect(() => {
		const opened = open.opened;
		if (opened) untrack(() => viewer.open(opened.manifest, asked));
	});
	// A link to another screen of the prototype that is open.
	$effect(() => {
		const { round, item } = asked;
		untrack(() => {
			if (!viewer.manifest || placeOf(round, item) === written || (!round && !item)) return;
			if (round && round !== viewer.round?.round && viewer.rounds.includes(round)) viewer.setRound(round);
			if (item && item !== viewer.item?.id) viewer.select(item);
		});
	});
	// The address follows what is looked at, a moment later, so a reload or a copied link comes back here.
	$effect(() => {
		const [round, item] = [viewer.round?.round, viewer.item?.id];
		if (!round || !item) return;
		const timer = setTimeout(() => {
			const url = new URL(page.url.href);
			const first = round === viewer.rounds.at(-1) && viewer.index === 0;
			if (first) ["round", "screen"].forEach((p) => url.searchParams.delete(p));
			else {
				url.searchParams.set("round", String(round));
				url.searchParams.set("screen", item);
			}
			written = first ? placeOf(null, null) : placeOf(round, item);
			if (url.href !== page.url.href) void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
		}, 300);
		return () => clearTimeout(timer);
	});
	// `?comment=<id>` (a notification, a link): its round and item, once the threads are read and the item is drawn.
	let wentTo: string | null = null;
	$effect(() => {
		const id = page.url.searchParams.get("comment");
		if (!id || id === wentTo || !viewer.shown || !comments.threads.some((t) => t.id === id)) return;
		wentTo = id;
		untrack(() => showComment(id));
	});

	// ── The prototype's own systems ──
	$effect(() => {
		const id = bundle?.id ?? null;
		untrack(() => {
			void review.load(id);
			raw.setObject(id);
		});
	});
	$effect(() => raw.provide(commands));
	$effect(() => {
		const [p, id, path] = [project?.id ?? null, bundle?.id ?? null, bundle?.path ?? null];
		untrack(() => void details.load(p, id, path));
	});
	$effect(() => {
		const [o, id] = [slug, bundle?.id];
		if (o && id) return backlinks.show(o, id);
	});
	// An agent wrote to it (the next round came in): read again behind what is on screen.
	$effect(() => {
		const [p, path] = [project?.id, bundle?.path];
		if (!p || !path) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const again = () => {
			clearTimeout(timer);
			timer = setTimeout(() => void open.again().then((m) => m && JSON.stringify(m) !== JSON.stringify(viewer.manifest) && viewer.refresh(m)), 600);
		};
		const off = prototypesApi.follow(p, (paths) => (!paths.length || paths.some((f) => f.startsWith(path))) && again());
		const back = () => document.visibilityState === "visible" && again();
		document.addEventListener("visibilitychange", back);
		// An agent writes inside its box, which says nothing: look now and then while the page is in front.
		const look = setInterval(back, LOOK_MS);
		return () => {
			clearTimeout(timer);
			clearInterval(look);
			off();
			document.removeEventListener("visibilitychange", back);
		};
	});
	onDestroy(() => review.dispose());

	// The screen gets the room beside the rail: no list of the project's places (they are behind ⌘\ and the rail).
	const shell = getShellState();
	$effect(() => untrack(() => shell?.frame.takeFullPage()));

	pageChrome("prototype", () => ({ title: open.opened ? open.title : null }));
	// Its address is a slug (or a block's id), which the registry does not know: the page names its tab.
	const nameTab = getNameTab();
	$effect(() => {
		const title = open.opened ? open.title : null;
		if (title) untrack(() => nameTab?.(title));
	});

	// ── Keys ──
	const ready = $derived(!!open.opened && !raw.raw && viewer.items.length > 0);
	$effect(() => {
		if (!ready) return;
		const offs = [
			commands.enter("prototype"),
			commands.provide("prototype.comment", () => toggleCommenting()),
			commands.provide("prototype.fit", () => viewer.view.fit()),
			commands.provide("prototype.actual", () => viewer.view.zoomTo(1)),
		];
		return () => offs.forEach((off) => off());
	});
	const elsewhere = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("input, textarea, select, video, audio, [contenteditable='true'], [role='menu'], [role='dialog'], [role='listbox'], [role='tablist'], [role='radiogroup']");
	function onkeydown(e: KeyboardEvent) {
		if (!ready || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === "Escape" && !document.querySelector("[aria-modal='true']") && review.escape()) return e.preventDefault();
		if (elsewhere(e)) return;
		if (e.key === " " && !(e.target instanceof Element && e.target.closest("button, a"))) moving = true;
		else if (e.key === "ArrowRight") viewer.step(1);
		else if (e.key === "ArrowLeft") viewer.step(-1);
		else if (e.key === "+" || e.key === "=") viewer.view.zoomBy(ZOOM_STEP);
		else if (e.key === "-") viewer.view.zoomBy(1 / ZOOM_STEP);
		else return;
		e.preventDefault();
	}

	// ── What is done here ──
	function toggleCommenting(on = !review.commenting) {
		review.setCommenting(on);
	}
	let toReveal = $state.raw<ProtoNote | null>(null); // ui-state: a comment to bring into view once its item is drawn
	function showComment(id: string) {
		toReveal = review.go(id);
		if (toReveal) asideOpen = true;
	}
	$effect(() => {
		const note = toReveal;
		if (!note || viewer.shown?.id !== note.itemId || viewer.shown?.round !== viewer.round?.round) return;
		untrack(() => {
			toReveal = null;
			if (note.area) viewer.view.reveal(note.area);
		});
	});
	function fullscreen() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else void root?.requestFullscreen();
	}
	function onmenu(id: ObjectMenuId) {
		if (!bundle) return;
		const dir = bundle.path.split("/").slice(0, -1).join("/");
		if (id === "files") void goto(filesHref(slug, scope, dir));
		else if (id === "raw") void raw.toggle();
		else if (id === "history") void goto(`/${slug}/${scope}/files/~history`);
		else if (id === "trash") {
			const back = page.url.pathname;
			void trashPrototype(bundle.id, open.title, () => void goto(back)).then((gone) => {
				if (gone) void goto(listHref, { replace: true });
			});
		}
	}

	// ── What is drawn ──
	const listHref = $derived(`/${slug}/${scope}/prototypes`);
	const crumbs = $derived(
		objectCrumbs({
			project: project ? { name: project.name, href: `/${slug}/${scope}` } : null,
			app: { label: "Prototypes", href: listHref },
			title: open.opened ? open.title : key,
			storage: page.url.searchParams.get("from") === "files" && bundle ? { path: bundle.path, filesHref: (dir) => filesHref(slug, scope, dir) } : null,
		}),
	);
	const bundleName = $derived(bundle?.path.split("/").pop() ?? "");
	const roundNo = $derived(viewer.round?.round ?? null);
	const roundTabs = $derived(viewer.rounds.map((n) => ({ value: String(n), label: `Round ${n}` })));
	/** There is something to review beside the stage; while it is being read the column keeps its place. */
	const reviewable = $derived(!open.missing && !open.error && (!open.opened || viewer.items.length > 0));
	const item = $derived(viewer.item);
	const files = $derived(item ? viewer.mediaOf(item) : undefined);
	/** The comments drawn on the stage are of what is on it, which may still be the item before. */
	const pins = $derived(viewer.shown && viewer.shown.round === roundNo ? review.pinsOn(viewer.shown.id) : []);
	const pending = $derived(review.pending && review.pending.itemId === viewer.shown?.id && review.pending.round === roundNo ? review.pending : null);
	const hrefOf = (k: string) => itemHref(slug, scope, k);
	const made = $derived(Object.fromEntries(Object.entries(review.made).map(([id, k]) => [id, { key: k, href: hrefOf(k) }])));
	const TABS = $derived<{ value: ReviewTab; label: string }[]>([
		{ value: "comments", label: "Comments" },
		...(viewer.rounds.length > 1 || viewer.round?.changes ? [{ value: "rounds" as const, label: "Rounds" }] : []),
		...(bundle ? [{ value: "details" as const, label: "Details" }] : []),
	]);
</script>

<svelte:head><title>{open.opened ? open.title : key} · Prototypes · Yard</title></svelte:head>
<svelte:window {onkeydown} onkeyup={(e) => e.key === " " && (moving = false)} onblur={() => (moving = false)} />

<div class="proto-page" data-prototype-page={key}>
	<ObjectPage
		{crumbs}
		back={{ label: "All prototypes", href: listHref }}
		raw={bundle ? raw : null}
		{bundleName}
		viewAs="a prototype"
		comments={reviewable && !phone ? { count: review.open, open: asideOpen, ontoggle: () => (asideOpen = !asideOpen) } : null}
		menu={bundle ? ["files", "history", "raw", "trash"] : []}
		menuLabel="Prototype settings"
		{onmenu}
		asideLabel="Comments, rounds and details"
	>
		{#snippet actions()}
			{#if !phone}{@render rounds()}{/if}
		{/snippet}

		{#if scopes.error}
			<div class="note"><EmptyState size="page" title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState></div>
		{:else if scopes.loaded && project === undefined}
			<div class="note"><EmptyState size="page" title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState></div>
		{:else if scopes.loaded && project === null}
			<div class="note"><EmptyState size="page" title="Pick a project" icon="pen-tool">A prototype is opened in its project.</EmptyState></div>
		{:else if open.missing}
			<div class="note"><EmptyState size="page" title="No such prototype" icon="pen-tool">This project has no prototype “{key}”. It may have been renamed or moved to the Trash.</EmptyState></div>
		{:else if open.error}
			<div class="note"><EmptyState size="page" title="The prototype could not be opened" icon="triangle-alert">{open.error}</EmptyState></div>
		{:else if open.opened && !viewer.items.length && viewer.manifest}
			<div class="note"><EmptyState size="page" title="No screens yet" icon="pen-tool">Nothing is in this round yet. Its screens show here once an agent has made them.</EmptyState></div>
		{:else}
			<div class="viewer" bind:this={root}>
				{#if phone && viewer.rounds.length > 1}<div class="phone-rounds">{@render rounds()}</div>{/if}
				<Stage
					shown={viewer.shown}
					view={viewer.view}
					waiting={viewer.waiting}
					commenting={review.commenting}
					{moving}
					{pins}
					focused={comments.focused}
					{pending}
					onplace={(area) => review.place(area)}
					onpin={showComment}
				>
					{#snippet composer()}
						<CommentComposer autofocus draft={comments.drafts[PLACED] ?? ""} placeholder="What about it? @ to ask an agent" busy={comments.busy === `start:${PLACED}`} ondraft={(text) => comments.setDraft(PLACED, text)} onsend={() => void review.savePlaced()} oncancel={() => review.escape()} />
					{/snippet}
				</Stage>
				<StageBar
					name={item ? clipName(item) : ""}
					index={viewer.index}
					count={viewer.items.length}
					percent={viewer.view.percent}
					commenting={review.commenting}
					canComment={review.enabled}
					page={item?.kind === "html" && !!files?.url}
					live={viewer.live}
					phones={item?.kind === "html"}
					phone={viewer.phone}
					narrow={phone}
					onstep={(by) => viewer.step(by)}
					oncomment={() => toggleCommenting()}
					onlive={() => viewer.setLive(!viewer.live)}
					onphone={() => viewer.setPhone(!viewer.phone)}
					onzoom={(d) => viewer.view.zoomBy(d > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)}
					onactual={() => viewer.view.zoomTo(1)}
					onfit={() => viewer.view.fit()}
					onfullscreen={fullscreen}
				/>
				<ItemStrip items={viewer.items} current={item?.id ?? null} thumb={(clip) => viewer.thumb(clip)} comments={review.countOf} onpick={(id) => viewer.select(id)} />
			</div>
			{#if phone && reviewable}{@render side()}{/if}
		{/if}

		{#snippet aside()}
			{@render side()}
		{/snippet}
	</ObjectPage>
</div>

{#snippet rounds()}
	{#if roundTabs.length > ROUND_TABS}
		<Select value={String(roundNo ?? "")} options={roundTabs.toReversed()} onchange={(v) => viewer.setRound(Number(v))} size="sm" label="Round" hideLabel />
	{:else if roundTabs.length > 1}
		<Segmented items={roundTabs} value={String(roundNo ?? "")} onchange={(v) => viewer.setRound(Number(v))} size="sm" role="radio" label="Round" />
	{/if}
{/snippet}

{#snippet side()}
	<div class="side">
		{#if TABS.length > 1}<div class="tabs"><Segmented items={TABS} value={review.tab} onchange={(v) => (review.tab = v as ReviewTab)} size="sm" label="Review" /></div>{/if}
		{#if review.tab === "rounds"}
			<ProtoRounds rounds={review.rounds} current={roundNo} said={review.changes.said} screens={review.changes.screens} onpick={(n) => viewer.setRound(n)} onscreen={(id) => viewer.select(id)} />
		{:else if review.tab === "details"}
			<ProtoInspector inside={insideText(viewer.items)} size={details.size} copies={details.copies} links={backlinks.result} org={slug} inProject={project?.id ?? null} cache={objectsCache} />
		{:else}
			<ProtoComments
				notes={review.notes}
				screen={item ? clipName(item) : null}
				enabled={!open.opened || review.enabled}
				focused={comments.focused}
				drafts={comments.drafts}
				busy={comments.busy}
				error={comments.error ?? (review.busy === null ? review.error : null)}
				showResolved={comments.showResolved}
				resolvedCount={review.resolvedCount}
				{made}
				making={review.busy?.startsWith("item:") ? review.busy.slice(5) : null}
				ongo={showComment}
				ondraft={(k, text) => comments.setDraft(k, text)}
				oncomment={() => void review.saveWhole()}
				onreply={(id) => void comments.reply(id)}
				onresolve={(id, on) => void comments.setResolved(id, on)}
				onmakeitem={(id) => void review.makeItem(id)}
				onshowresolved={(on) => (comments.showResolved = on)}
			/>
		{/if}
		{#if review.enabled && review.tab !== "details"}
			<ProtoAgentPanel
				round={roundNo}
				open={review.open}
				prompt={review.prompt}
				busy={review.busy}
				started={review.started}
				itemHref={hrefOf}
				onprompt={(text) => (review.prompt = text)}
				onrefine={() => void review.ask("refine")}
				onimplement={() => void review.ask("implement")}
			/>
		{/if}
	</div>
{/snippet}

<style>
	.proto-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.viewer {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-width: 0;
		min-height: 0;
		background: var(--bg);
	}
	.note {
		padding: 20px;
	}
	.side {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.tabs {
		flex: none;
		padding: 8px 14px;
		border-bottom: 1px solid var(--line);
	}
	.phone-rounds {
		flex: none;
		padding: 8px 12px;
		overflow-x: auto;
		border-bottom: 1px solid var(--line);
	}
	@media (max-width: 640px) {
		.viewer {
			height: min(72vh, 620px);
		}
		.side {
			height: auto;
			border-top: 1px solid var(--line);
		}
	}
</style>
