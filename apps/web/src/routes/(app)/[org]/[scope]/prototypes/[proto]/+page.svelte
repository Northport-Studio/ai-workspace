<script lang="ts">
	/*
	 * A prototype's page (A45): `/[org]/[scope]/prototypes/<name>` plays a round of a `.yproto` bundle (or, by the block
	 * id an old address had, a prototype still kept as a canvas block): the player, its timeline, the round picker and
	 * where it stands. `?screen=<id>` starts on that screen (old links); `?round=<n>` on that round.
	 * Seam: the object frame (`#lib/objects/ObjectPage.svelte`, wave 7 objects) was not there yet, so the page uses
	 * PageShell; when it is, the player becomes its "Play" tab and the round's files its "Raw" tab.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, EmptyState, Icon, PageShell, PrototypeChangeLog, Segmented, Skeleton } from "@yard/shared/ui";
	import Player from "#lib/prototypes/Player.svelte";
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
	const round = $derived(player.round);
	const selected = $derived(player.selectedClip);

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
	onDestroy(() => player.destroy());

	$effect(() => {
		if (!open.opened) return;
		const offs = [commands.provide("prototype.play", () => player.toggle())];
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
					/>
					<div class="p-card">
						<Timeline tracks={player.tracks} duration={player.duration} t={player.t} selected={player.selected} onseek={(ms) => player.seek(ms)} onselect={(id) => player.seekClip(id)} />
					</div>
				</div>
				<aside class="side">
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
					{#if round?.changes}<PrototypeChangeLog round={round.round} changed={round.changes.changed} untouched={round.changes.untouched} />{/if}
				</aside>
			</div>
		{/if}
	</PageShell>
</div>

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
