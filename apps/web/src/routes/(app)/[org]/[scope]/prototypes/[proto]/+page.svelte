<script lang="ts">
	/*
	 * A prototype's page (A45): `/[org]/[scope]/prototypes/<name>` plays a round of a `.yproto` bundle (or, by the block
	 * id an old address had, a prototype still kept as a canvas block): the player, its timeline, the round picker and
	 * where it stands. `?screen=<id>` starts on that screen (old links); `?round=<n>` on that round; `?comment=<id>` at
	 * that comment's moment. Beside it (A46, A47): the round's comments at moments and pins, its rounds and Changes,
	 * Refine and Implement, and pins → items; Present shows the round full screen to comment on it.
	 * Seam: the object frame (`#lib/objects/ObjectPage.svelte`, wave 7 objects) was not there yet, so the page uses
	 * PageShell; when it is, the player becomes its "Play" tab and the round's files its "Raw" tab.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, EmptyState, Icon, PageShell, Segmented, Skeleton } from "@yard/shared/ui";
	import Player from "#lib/prototypes/Player.svelte";
	import Present from "#lib/prototypes/Present.svelte";
	import ProtoAgentPanel from "#lib/prototypes/ProtoAgentPanel.svelte";
	import ProtoComments from "#lib/prototypes/ProtoComments.svelte";
	import ProtoRounds from "#lib/prototypes/ProtoRounds.svelte";
	import { ProtoReview, type ReviewTab } from "#lib/prototypes/proto-review.svelte.ts";
	import { itemHref } from "#lib/items/format.ts";
	import Timeline from "#lib/prototypes/Timeline.svelte";
	import { prototypesApi } from "#lib/prototypes/client.ts";
	import { PlayerState, PrototypeOpen } from "#lib/prototypes/player.svelte.ts";
	import { clock } from "#lib/prototypes/prototypes-list.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const key = $derived(page.params.proto ?? "");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const open = new PrototypeOpen(prototypesApi);
	const player = new PlayerState(() => open.media);
	const review = new ProtoReview(player, () => open.opened?.manifest ?? null);
	const round = $derived(player.round);
	const selected = $derived(player.selectedClip);
	const comments = review.comments;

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
		const opened = open.opened;
		void review.load(opened?.source === "bundle" ? opened.object.id : null);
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
	const listHref = $derived(`/${page.params.org}/${scope}/prototypes`);
	const filesAt = $derived(open.opened?.source === "bundle" && page.params.org ? filesHref(page.params.org, scope, open.opened.object.path) : null);

	function pickRound(value: string) {
		player.setRound(Number(value));
		const url = new URL(page.url.href);
		url.searchParams.set("round", value);
		url.searchParams.delete("screen");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	const TABS = $derived<{ value: ReviewTab; label: string }[]>([
		{ value: "comments", label: review.notes.length ? `Comments ${review.notes.length}` : "Comments" },
		{ value: "rounds", label: `Rounds ${player.rounds.length}` },
		{ value: "changes", label: "Changes" },
	]);
	const hrefOf = (key: string) => itemHref(page.params.org ?? "", scope, key);
	const made = $derived(Object.fromEntries(review.made.map((m) => [m.threadId, { key: m.key, href: hrefOf(m.key) }])));
	const openCount = $derived(review.notes.filter((n) => !n.thread.resolved).length);

	function presentKey(e: KeyboardEvent) {
		if (!review.key(e)) player.key(e);
	}
</script>

<svelte:head><title>{open.title} · Prototypes · Yard</title></svelte:head>

<div class="proto-page" data-prototype-page={key}>
	<PageShell title={open.title}>
		{#snippet actions()}
			<a class="p-btn ghost sm" href={listHref}><Icon name="chevron-left" size="sm" />Prototypes</a>
			{#if open.stage}<span class="p-badge {open.stage.tone}" title={open.stage.detail}>{open.stage.label}</span>{/if}
			{#if open.opened?.source === "canvas"}<span class="p-badge outline" title="Kept as a block of the canvas until the project is moved to bundles">On the canvas</span>{/if}
			{#if ROUNDS.length > 1}
				<Segmented items={ROUNDS} value={String(round?.round ?? "")} onchange={pickRound} size="sm" role="radio" label="Round" />
			{/if}
			{#if filesAt}<Button variant="ghost" size="sm" icon="folder-open" href={filesAt}>Files</Button>{/if}
			{#if open.opened}<Button size="sm" icon="presentation" onclick={() => review.present(true)} data-proto-present-open>Present</Button>{/if}
		{/snippet}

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
			<div class="body">
				<div class="stack">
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
				</div>
				<aside class="side">
					<div class="p-card review">
						<div class="tabs"><Segmented items={TABS} value={review.tab} onchange={(v) => review.setTab(v as ReviewTab)} size="sm" label="Review" /></div>
						{#if review.tab === "comments"}
							{@render commentList()}
						{:else}
							<ProtoRounds view={review.tab} rounds={review.rounds} current={round?.round ?? null} said={review.changes.said} screens={review.changes.screens} onpick={(n) => pickRound(String(n))} onscreen={(id) => player.seekClip(id)} />
						{/if}
					</div>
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
							<div class="p-int-name">{clip.name ?? clip.src.split("/").at(-1)}</div>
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
				</aside>
			</div>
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
	</PageShell>
</div>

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
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.proto-page > :global(.p-main) {
		grid-area: auto;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 300px;
		gap: 16px;
		align-items: start;
	}
	.stack,
	.side {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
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
		max-height: 560px;
		min-height: 0;
		overflow: hidden;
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
		.body {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
