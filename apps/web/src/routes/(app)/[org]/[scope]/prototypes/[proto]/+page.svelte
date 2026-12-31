<script lang="ts">
	/*
	 * A prototype's page (A45, round-3 `files-open`): `/[org]/[scope]/prototypes/<name>` plays a round of a `.yproto`
	 * bundle (or, by the block id an old address had, a prototype still kept as a canvas block) in the object frame
	 * (`ObjectPage`): where it is, View / Raw (⌥R), the comments toggle and ⋯ (Show in Files, Version history, Raw,
	 * Move to Trash…). The view: its name, Present and New round, the kind filter, the player with its timeline, and
	 * "In this round" (the round's files; one clicked moves the playhead to it). Beside it, the Details inspector
	 * (Inside / Size / Edited, Copies, Linked in) over the round's comments, rounds and Changes (A46, A47); Refine and
	 * Implement and the clip at the playhead under the view. `?screen=<id>` starts on that screen (old links);
	 * `?round=<n>` on that round; `?comment=<id>` at that comment's moment. Present shows the round full screen.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, EmptyState, Icon, Segmented, Skeleton } from "@yard/shared/ui";
	import ObjectPage from "#lib/objects/ObjectPage.svelte";
	import { objectCrumbs, type ObjectMenuId } from "#lib/objects/object-page.svelte.ts";
	import { httpRawIO } from "#lib/objects/raw-api.ts";
	import { RawEditState } from "#lib/objects/raw.svelte.ts";
	import Player from "#lib/prototypes/Player.svelte";
	import Present from "#lib/prototypes/Present.svelte";
	import ProtoAgentPanel from "#lib/prototypes/ProtoAgentPanel.svelte";
	import ProtoComments from "#lib/prototypes/ProtoComments.svelte";
	import ProtoInspector from "#lib/prototypes/ProtoInspector.svelte";
	import ProtoRounds from "#lib/prototypes/ProtoRounds.svelte";
	import { clipName, filterClips, insideText, kindCounts, kindItems, protoSubtitle, roundClips, roundSummary, screensFolder, stageBadges, type KindFilter } from "#lib/prototypes/proto-details.ts";
	import { ProtoDetails } from "#lib/prototypes/proto-details.svelte.ts";
	import { ProtoReview, type ReviewTab } from "#lib/prototypes/proto-review.svelte.ts";
	import { itemHref } from "#lib/items/format.ts";
	import { errorText } from "#lib/format/nav.ts";
	import Timeline from "#lib/prototypes/Timeline.svelte";
	import { prototypesApi } from "#lib/prototypes/client.ts";
	import { CLIP_ICON, PlayerState, PrototypeOpen } from "#lib/prototypes/player.svelte.ts";
	import { clock } from "#lib/prototypes/prototypes-list.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { filesApi } from "#lib/files/client.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { BacklinkList } from "#lib/shell/chip/backlinks.svelte.ts";
	import { objectCache } from "#lib/shell/chip/resolve.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const key = $derived(page.params.proto ?? "");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const open = new PrototypeOpen(prototypesApi);
	const player = new PlayerState(() => open.media);
	const review = new ProtoReview(player, () => open.opened?.manifest ?? null);
	const raw = new RawEditState(httpRawIO, () => "proto");
	const details = new ProtoDetails({ tree: httpRawIO.tree, copies: filesApi.copies });
	const objectsCache = objectCache();
	const backlinks = new BacklinkList({ cache: objectsCache });
	const round = $derived(player.round);
	const selected = $derived(player.selectedClip);
	const comments = review.comments;
	const phone = $derived(viewport.phone);
	/** The bundle, when it is one (not a canvas block): Raw, Details, Show in Files. */
	const bundle = $derived(open.opened?.source === "bundle" ? open.opened.object : null);

	let kind = $state<KindFilter>("all"); // ui-state: which kinds of the round's files "In this round" shows
	let asideOpen = $state(true); // ui-state: the Details column is open

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!scopes.loaded || !project) return;
		void open.load(project.id, key);
	});
	$effect(() => {
		const opened = open.opened;
		if (!opened) return;
		player.open(opened.manifest, page.url.searchParams.get("screen"));
		const n = Number(page.url.searchParams.get("round"));
		if (n && opened.manifest.rounds.some((r) => r.round === n)) player.setRound(n);
	});
	$effect(() => {
		void review.load(bundle?.id ?? null);
	});
	$effect(() => raw.setObject(bundle?.id ?? null));
	$effect(() => raw.provide(commands));
	$effect(() => {
		void details.load(project?.id ?? null, bundle?.id ?? null, bundle?.path ?? null);
	});
	$effect(() => {
		const [o, id] = [slug, bundle?.id];
		if (o && id) return backlinks.show(o, id);
	});
	// `?comment=<id>` (a notification, a link): its round and moment, once the threads are read.
	let wentTo: string | null = null; // ui-state: the linked comment was gone to once
	$effect(() => {
		const id = page.url.searchParams.get("comment");
		const thread = id ? comments.threads.find((t) => t.id === id) : undefined;
		if (!id || !thread || wentTo === id) return;
		wentTo = id;
		const r = thread.anchor.kind === "time" || thread.anchor.kind === "frame" ? thread.anchor.round : undefined;
		if (r && r !== player.round?.round) player.setRound(r);
		review.go(id);
	});
	onDestroy(() => {
		player.destroy();
		review.dispose();
	});

	$effect(() => {
		if (!open.opened) return;
		const offs = [commands.provide("prototype.play", () => player.toggle()), commands.provide("prototype.present", () => review.present(!review.presenting))];
		return () => offs.forEach((off) => off());
	});

	const ROUNDS = $derived(player.rounds.map((n) => ({ value: String(n), label: `Round ${n}` })));
	const listHref = $derived(`/${slug}/${scope}/prototypes`);
	const crumbs = $derived(
		objectCrumbs({
			project: project ? { name: project.name, href: `/${slug}/${scope}` } : null,
			app: { label: "Prototypes", href: listHref },
			title: open.title,
			storage: page.url.searchParams.get("from") === "files" && bundle ? { path: bundle.path, filesHref: (dir) => filesHref(slug, scope, dir) } : null,
		}),
	);
	const bundleName = $derived(bundle?.path.split("/").pop() ?? "");
	const ext = $derived(bundleName.includes(".") ? bundleName.slice(bundleName.lastIndexOf(".")) : "");

	// The round's files: the kind filter's counts and "In this round".
	const clips = $derived(roundClips(round ?? null));
	const counts = $derived(kindCounts(clips));
	const KINDS = $derived(kindItems(counts));
	const shots = $derived(filterClips(clips, kind));
	const folder = $derived(screensFolder(clips));
	const badges = $derived(stageBadges(player.screen, player.screens, player.playingClips));
	const subtitle = $derived(protoSubtitle(round?.round ?? null, player.rounds.length, details.size?.files ?? null, null));

	function pickRound(value: string) {
		player.setRound(Number(value));
		kind = "all";
		const url = new URL(page.url.href);
		url.searchParams.set("round", value);
		url.searchParams.delete("screen");
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}

	const TABS = $derived<{ value: ReviewTab; label: string }[]>([
		{ value: "comments", label: review.notes.length ? `Comments ${review.notes.length}` : "Comments" },
		{ value: "rounds", label: `Rounds ${player.rounds.length}` },
		{ value: "changes", label: "Changes" },
	]);
	const hrefOf = (key: string) => itemHref(slug, scope, key);
	const made = $derived(Object.fromEntries(review.made.map((m) => [m.threadId, { key: m.key, href: hrefOf(m.key) }])));
	const openCount = $derived(review.notes.filter((n) => !n.thread.resolved).length);

	function presentKey(e: KeyboardEvent) {
		if (!review.key(e)) player.key(e);
	}

	/** New round: an agent refines this round into the next one, with the open comments (as Refine does). */
	function newRound() {
		void review.ask("refine");
	}

	function onmenu(id: ObjectMenuId) {
		if (!bundle) return;
		const dir = bundle.path.split("/").slice(0, -1).join("/");
		if (id === "files") void goto(filesHref(slug, scope, dir));
		else if (id === "raw") void raw.toggle();
		else if (id === "history") void goto(`/${slug}/${scope}/files/~history`);
		else if (id === "trash") void trash();
	}

	async function trash() {
		if (!bundle || !project || !confirm(`Move "${open.title}" to the Trash? It can be restored from there.`)) return;
		try {
			await filesApi.putInTrash(project.id, [bundle.path]);
			void goto(listHref, { replace: true, reset: false });
		} catch (err) {
			toasts.show(`The prototype could not be moved to the Trash: ${errorText(err)}`, "error");
		}
	}
</script>

<svelte:head><title>{open.title} · Prototypes · Yard</title></svelte:head>

<div class="proto-page" data-prototype-page={key}>
	<ObjectPage
		{crumbs}
		raw={bundle ? raw : null}
		{bundleName}
		viewAs="a prototype"
		comments={open.opened ? { count: openCount, open: asideOpen, ontoggle: () => (asideOpen = !asideOpen) } : null}
		menu={bundle ? ["files", "history", "raw", "trash"] : []}
		menuLabel="Prototype settings"
		{onmenu}
		asideLabel="Details and comments"
	>
		{#snippet actions()}
			{#if open.stage}<span class="p-badge {open.stage.tone}" title={open.stage.detail}>{open.stage.label}</span>{/if}
			{#if open.opened?.source === "canvas"}<span class="p-badge outline" title="Kept as a block of the canvas until the project is moved to bundles">On the canvas</span>{/if}
			{#if ROUNDS.length > 1 && !phone}
				<Segmented items={ROUNDS} value={String(round?.round ?? "")} onchange={pickRound} size="sm" role="radio" label="Round" />
			{/if}
		{/snippet}

		<div class="view">
			{#if scopes.error}
				<EmptyState title="The projects could not be read" icon="triangle-alert">{scopes.error}</EmptyState>
			{:else if scopes.loaded && project === undefined}
				<EmptyState title="No such project" icon="folder-open">There is no project “{scope}” in this org, or you cannot open it.</EmptyState>
			{:else if scopes.loaded && project === null}
				<EmptyState title="Pick a project" icon="pen-tool">A prototype is opened in its project.</EmptyState>
			{:else if open.missing}
				<EmptyState title="No such prototype" icon="pen-tool">This project has no prototype “{key}”. It may have been renamed or moved to the trash.</EmptyState>
			{:else if open.error}
				<div class="p-alert danger" role="alert"><div class="p-alert-title">The prototype could not be opened</div><div>{open.error}</div></div>
			{:else if !open.opened}
				<div class="stack"><Skeleton width="100%" height="420px" /><Skeleton width="100%" height="120px" /></div>
			{:else}
				<div class="title">
					<span class="p-bicon lg" data-type="proto"><Icon name="frame" /></span>
					<div class="name">
						<h1 class="p-h3">{open.title}{#if ext}<span class="p-ext">{ext}</span>{/if}</h1>
						<span class="p-c3 p-sm">{subtitle}</span>
					</div>
					<div class="title-acts">
						<Button size="sm" icon="play" onclick={() => review.present(true)} data-proto-present-open>Present</Button>
						<Button size="sm" icon="refresh-cw" disabled={!review.enabled || review.busy !== null} loading={review.busy === "refine"} onclick={newRound} title="An agent makes the next round from this one and its open comments" data-proto-new-round>New round</Button>
					</div>
				</div>
				{#if phone && ROUNDS.length > 1}
					<Segmented items={ROUNDS} value={String(round?.round ?? "")} onchange={pickRound} size="sm" role="radio" label="Round" />
				{/if}
				<div class="kinds">
					<Segmented items={KINDS} value={kind} onchange={(v) => (kind = v as KindFilter)} size="sm" label="Show kind" />
					<span class="p-c3 p-sm note">A prototype holds any media · plays as one timeline</span>
				</div>
				<Player
					screen={player.screen}
					screens={player.screens}
					playing={player.playingClips}
					media={player.media}
					t={player.t}
					duration={player.duration}
					paused={!player.playing}
					live={player.live}
					phone={player.phone}
					{badges}
					ontoggle={() => player.toggle()}
					onseek={(ms) => player.seek(ms)}
					onnext={() => player.next()}
					onprev={() => player.prev()}
					onlive={(on) => (player.live = on)}
					onphone={(on) => (player.phone = on)}
					onkey={(e) => player.key(e)}
					markers={review.markers}
					onmarker={(id) => review.go(id)}
				/>
				<div class="p-card">
					<Timeline tracks={player.tracks} duration={player.duration} t={player.t} selected={player.selected} onseek={(ms) => player.seek(ms)} onselect={(id) => player.seekClip(id)} />
				</div>
				<section class="shots" aria-label="In this round" data-proto-shots>
					<div class="shots-head"><span class="p-h4">In this round</span><span class="p-c3 p-sm">{folder ? `${folder} · ` : ""}{roundSummary(kindCounts(shots))} · click one, the timeline jumps there</span></div>
					<div class="p-shots">
						{#each shots as clip, i (clip.id)}
							{@const thumb = clip.kind === "html" || clip.kind === "image" ? player.media[clip.id]?.url : null}
							<button type="button" class="p-shot" class:is-current={clip.id === player.screen?.id || clip.id === player.selected} aria-current={clip.id === player.screen?.id ? "true" : undefined} onclick={() => player.seekClip(clip.id)} data-proto-shot={clip.id}>
								<span class="p-shot-thumb">
									{#if thumb}<img src={thumb} alt="" />{:else}<span class="ph"><Icon name={CLIP_ICON[clip.kind]} /></span>{/if}
									{#if clip.kind === "image"}<span class="p-tile-ext">{clip.src.split(".").at(-1)?.toUpperCase()}</span>{/if}
								</span>
								<span class="p-shot-name"><span class="p-c3">{i + 1}</span><span class="p-ell">{clipName(clip)}</span></span>
							</button>
						{:else}
							<p class="p-c3">No {kind === "all" ? "files" : KINDS.find((k) => k.value === kind)?.label.split(" ")[0]} in this round.</p>
						{/each}
					</div>
				</section>
				<div class="more">
					<ProtoAgentPanel
						round={round?.round ?? null}
						open={openCount}
						prompt={review.prompt}
						busy={review.busy}
						error={review.busy === null && review.error ? review.error : null}
						enabled={review.enabled}
						started={review.started}
						itemHref={hrefOf}
						onprompt={(text) => (review.prompt = text)}
						onrefine={() => void review.ask("refine")}
						onimplement={() => void review.ask("implement")}
					/>
					<section class="p-card pad" data-proto-selected>
						<h2 class="p-field-label">{selected ? "Clip" : "Screen"}</h2>
						{#if selected ?? player.screen}
							{@const clip = (selected ?? player.screen)!}
							<div class="p-int-name">{clipName(clip)}</div>
							<dl class="p-dl">
								<dt>File</dt><dd class="p-mono p-ell">{clip.src}</dd>
								<dt>At</dt><dd>{clock(clip.startMs)} for {clock(clip.durationMs)}</dd>
								{#if clip.capture}<dt>Kind</dt><dd>A capture of the page as it is today</dd>{/if}
							</dl>
							{#if clip.transcript}<p class="p-c3 transcript">{clip.transcript}</p>{/if}
						{:else}
							<p class="p-c3">Nothing at the playhead.</p>
						{/if}
					</section>
				</div>
				{#if phone}{@render inspector()}{/if}
				{#if review.presenting}
					<Present
						title={open.title}
						round={round?.round ?? null}
						screen={player.screen}
						media={player.media}
						t={player.t}
						duration={player.duration}
						paused={!player.playing}
						phone={player.phone}
						markers={review.markers}
						pins={review.pins}
						focused={comments.focused}
						pinning={review.pinning}
						pending={review.pending}
						pinDraft={comments.drafts["new:pin"] ?? ""}
						pinBusy={comments.busy === "start:new:pin"}
						ontoggle={() => player.toggle()}
						onseek={(ms) => player.seek(ms)}
						onnext={() => player.next()}
						onprev={() => player.prev()}
						onexit={() => review.present(false)}
						onkey={presentKey}
						onpinning={(on) => review.setPinning(on)}
						onstage={(x, y) => review.dropPin(x, y)}
						onpindraft={(text) => comments.setDraft("new:pin", text)}
						onsavepin={() => void review.savePin()}
						oncancelpin={() => review.cancelPin()}
						onnote={(id) => review.go(id)}
					>
						{#snippet side()}{@render commentList()}{/snippet}
					</Present>
				{/if}
			{/if}
		</div>

		{#snippet aside()}
			{#if open.opened && !phone}{@render inspector()}{/if}
		{/snippet}
	</ObjectPage>
</div>

{#snippet inspector()}
	<ProtoInspector inside={insideText(clips)} size={details.size} copies={details.copies} links={backlinks.result} org={slug} inProject={project?.id ?? null} cache={objectsCache}>
		{#snippet comments()}
			<div class="review">
				<div class="tabs"><Segmented items={TABS} value={review.tab} onchange={(v) => review.setTab(v as ReviewTab)} size="sm" label="Review" /></div>
				{#if review.tab === "comments"}
					{@render commentList()}
				{:else}
					<ProtoRounds view={review.tab} rounds={review.rounds} current={round?.round ?? null} said={review.changes.said} screens={review.changes.screens} onpick={(n) => pickRound(String(n))} onscreen={(id) => player.seekClip(id)} />
				{/if}
			</div>
		{/snippet}
	</ProtoInspector>
{/snippet}

{#snippet commentList()}
	<ProtoComments
		notes={review.notes}
		t={player.t}
		round={round?.round ?? null}
		enabled={review.enabled}
		focused={comments.focused}
		drafts={comments.drafts}
		busy={comments.busy}
		error={comments.error ?? review.error}
		showResolved={comments.showResolved}
		resolvedCount={comments.resolvedCount}
		picked={review.picked}
		{made}
		making={review.busy === "items"}
		pinning={review.pinning}
		ongo={(id) => review.go(id)}
		ondraft={(key, text) => comments.setDraft(key, text)}
		oncomment={() => void review.commentNow()}
		onreply={(id) => void comments.reply(id)}
		onresolve={(id, on) => void comments.setResolved(id, on)}
		onpick={(id) => review.togglePick(id)}
		onpickall={(on) => review.pickAll(on)}
		onmakeitems={() => void review.makeItems()}
		onshowresolved={(on) => (comments.showResolved = on)}
		onpin={(on) => {
			if (on && !review.presenting) review.present(true);
			review.setPinning(on);
		}}
	/>
{/snippet}

<style>
	.proto-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.view {
		padding: 16px 20px 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		flex-wrap: wrap;
	}
	.name {
		min-width: 0;
		flex: 1;
	}
	.name h1 {
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name .p-ext {
		font-weight: 400;
	}
	.title-acts {
		display: flex;
		gap: 6px;
		margin-left: auto;
	}
	.kinds {
		display: flex;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
		min-width: 0;
	}
	.kinds > :global(.p-seg) {
		max-width: 100%;
		overflow-x: auto;
	}
	.shots-head {
		display: flex;
		align-items: baseline;
		gap: 8px;
		flex-wrap: wrap;
	}
	.shots .p-shots {
		margin-top: 6px;
		overflow-x: auto;
	}
	.p-shot {
		flex: 0 0 140px;
		text-align: left;
		background: none;
		border: 0;
		color: inherit;
		cursor: pointer;
	}
	.p-shot-thumb {
		display: block;
		background: var(--media-bg);
	}
	.p-shot-thumb img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.p-shot-thumb .p-tile-ext {
		position: absolute;
		right: 6px;
		bottom: 6px;
	}
	.ph {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--media-text-3);
	}
	.more {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 12px;
		align-items: start;
	}
	.pad {
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	h2 {
		margin: 0;
	}
	.review {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.tabs {
		padding: 8px 12px;
		border-bottom: 1px solid var(--line);
	}
	.transcript {
		margin: 0;
		white-space: pre-wrap;
	}
	@media (max-width: 960px) {
		.more {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 640px) {
		.view {
			padding: 12px;
		}
		.note {
			display: none;
		}
		.p-shot {
			flex-basis: 112px;
		}
	}
</style>
