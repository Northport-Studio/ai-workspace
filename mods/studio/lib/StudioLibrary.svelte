<script lang="ts">
	/*
	 * Library: All, Clips, Music, Graphics or Voice. Clips, music and graphics as a grid of posters (an "Old build" badge on footage older than the newest
	 * build) with the chosen clip's Source at the right: build, commit, project, who captured it and how, where it is
	 * used, and Re-capture or Keep as is. Voice: phrases cut from finished voice-overs, by group, each with play, its
	 * length, its takes and how often it was used (or until when it may be).
	 */
	import { Button, Icon, IconButton } from "@yard/shared/ui";
	import StudioPoster from "./StudioPoster.svelte";
	import { phraseGroups, takeName, tintOf, type AssetKind, type LibraryFilter } from "@yard/web/lib/studio/studio.ts";
	import type { StudioState } from "./studio.svelte.ts";

	interface Props {
		studio: StudioState;
	}

	let { studio }: Props = $props();

	let playing = $state<string | null>(null); // ui-state: the phrase whose take is playing
	let audio: HTMLAudioElement | null = null;

	const count = (kind: AssetKind) => studio.clips.filter((c) => c.asset === kind).length;
	const filters = $derived<{ value: LibraryFilter; label: string; count: number }[]>([
		{ value: "all", label: "All", count: studio.clips.length + studio.phrases.length },
		{ value: "clips", label: "Clips", count: count("clip") },
		{ value: "music", label: "Music", count: count("music") },
		{ value: "graphics", label: "Graphics", count: count("graphic") },
		{ value: "voice", label: "Voice", count: studio.phrases.length },
	]);
	const outdated = $derived(studio.shown.filter((c) => c.outdated).length);
	const none: Record<LibraryFilter, string> = {
		all: "Nothing in the library yet. Agents capture clips from builds, and record where each came from.",
		clips: "No clips yet. Agents capture them from builds, and record where each came from.",
		music: "No music yet. Add a track, or ask the Studio agent for one.",
		graphics: "No graphics yet. Title cards, logos and overlays land here.",
		voice: "",
	};
	const clip = $derived(studio.clip);
	const groups = $derived(phraseGroups(studio.phrases));
	const short = (commit: string | undefined) => (commit ? commit.slice(0, 7) : null);
	const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
	/** A waveform's bars, the same for the same phrase. */
	const bars = (id: string) => Array.from({ length: 28 }, (_, i) => 30 + ((tintOf(`${id}${i}`) * 7) % 70));

	function play(id: string, take: string | undefined): void {
		audio?.pause();
		if (playing === id || !take) {
			playing = null;
			return;
		}
		audio = new Audio(studio.session.fileUrl(take));
		audio.onended = () => (playing = null);
		void audio.play().catch(() => (playing = null));
		playing = id;
	}
</script>

<div class="filters">
	{#each filters as f (f.value)}
		<Button variant="secondary" size="sm" pressed={studio.filter === f.value} onclick={() => (studio.filter = f.value)} data-studio-filter={f.value}>{f.label} <span class="p-c3">{f.count}</span></Button>
	{/each}
	<span class="p-grow"></span>
	{#if outdated && studio.newest && studio.filter !== "voice"}
		<span class="p-badge warning"><Icon name="flag" size="xs" />Older than {studio.newest} · {outdated}</span>
	{/if}
</div>

{#if studio.filter !== "voice" && (studio.filter !== "all" || studio.clips.length || !studio.phrases.length)}
	<section class="clips" data-studio-clips>
		{#if !studio.shown.length}
			<p class="p-c2 empty">{none[studio.filter]}</p>
		{:else}
			<ul class="clip-grid">
				{#each studio.shown as c (c.id)}
					{@const project = studio.project(c.source.project_id)}
					<li data-studio-clip={c.id} data-outdated={c.outdated ? "" : undefined}>
						<button type="button" class={["p-card clip", c.id === clip?.id && "chosen", c.outdated && "old"]} aria-pressed={c.id === clip?.id} onclick={() => (studio.clipId = c.id)}>
							<StudioPoster id={c.id} src={c.file ? studio.session.fileUrl(c.file) : null} file={c.file} length={c.length} badge={c.outdated ? "Old build" : null} badgeTone="warn" aspect={16 / 9} />
							<span class="clip-text">
								<span class="p-ell strong">{c.title}</span>
								<span class="p-c2 p-sm clip-source" data-studio-source>
									{#if c.source.build}<span class={["p-badge", c.outdated ? "warning" : "success"]}>{c.source.build}</span>{:else}<span class="p-badge">uploaded</span>{/if}
									<span class="p-ell">{project?.title ?? (c.source.project_id ? "Closed project" : c.source.captured_by ? `by ${c.source.captured_by}` : "")}</span>
								</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
			{#if clip}
				{@const project = studio.project(clip.source.project_id)}
				<aside class="p-card panel" data-studio-clip-panel={clip.id}>
					<StudioPoster id={clip.id} src={clip.file ? studio.session.fileUrl(clip.file) : null} file={clip.file} length={clip.length} badge={clip.outdated ? "Old build" : null} badgeTone="warn" />
					<div class="p-card-body p-vstack panel-body">
						<span class="strong">{clip.title}</span>
						<dl class="p-kv">
							<dt>{clip.source.build ? "Build" : "Added"}</dt><dd>{#if clip.source.build}<span class={["p-badge", clip.outdated ? "warning" : "success"]}>{clip.source.build}</span> · {/if}{day(clip.capturedAt)}</dd>
							{#if clip.source.commit}<dt>Commit</dt><dd class="p-mono p-ell">{short(clip.source.commit)}</dd>{/if}
							<dt>Project</dt><dd class="p-ell">{project?.title ?? (clip.source.project_id ? "A closed project" : "None")}</dd>
							{#if clip.source.captured_by}<dt>Captured</dt><dd class="p-ell">by {clip.source.captured_by}</dd>{/if}
							{#if clip.source.recipe}<dt>Recipe</dt><dd>{clip.source.recipe}</dd>{/if}
						</dl>
						{#if clip.note}<p class="p-c2">{clip.note}</p>{/if}
					</div>
					{#if clip.usedIn.length}
						<div class="p-vstack panel-part">
							<h3 class="p-c2 p-sm part-head">Used in</h3>
							<div class="p-chips">
								{#each clip.usedIn as key (key)}
									{@const v = studio.videos.find((x) => x.id === key) ?? studio.videos.find((x) => x.outputs.some((o) => o.id === key))}
									{@const o = v?.outputs.find((x) => x.id === key)}
									<span class={["p-badge", v && v.state !== "done" && "warning"]}>{v ? (o ? `${v.title} · ${o.title}` : v.title) : key}{v?.state === "done" ? " published" : ""}</span>
								{/each}
							</div>
						</div>
					{/if}
					{#if clip.outdated && studio.canEdit}
						<div class="p-card-foot panel-actions">
							<Button variant="primary" size="sm" icon="refresh-cw" onclick={() => studio.ask(`Re-capture “${clip.title}” on ${studio.newest}${clip.source.recipe ? ` with its recipe (${clip.source.recipe})` : ""}, with the same trim and crop, and swap it in every unpublished video that uses it.`)}><span data-studio-recapture>Re-capture on {studio.newest}</span></Button>
							<Button variant="secondary" size="sm" loading={studio.busy === clip.id} onclick={() => void studio.keepClip(clip.id)}><span data-studio-keep>Keep as is</span></Button>
						</div>
					{/if}
				</aside>
			{/if}
		{/if}
	</section>
{/if}

{#if studio.filter === "all" || studio.filter === "voice"}
	<section class="p-vstack voice" data-studio-voice>
		{#if studio.filter === "all"}<h2 class="voice-head"><Icon name="mic" size="sm" />Voice library</h2>{/if}
		{#if !studio.phrases.length}
			<p class="p-c2 empty">No phrases yet. Keep takes like “Wishlist it now on Steam” so short outros don't need a new recording.</p>
		{/if}
		{#each groups as group (group.name)}
			<h3 class="p-c2 group-head">{group.name} <span class="p-c3">· {group.phrases.length}</span></h3>
			<ul class="phrases">
				{#each group.phrases as phrase (phrase.id)}
					<li class={["p-card phrase", playing === phrase.id && "playing"]} data-studio-phrase={phrase.id}>
						<IconButton label={playing === phrase.id ? "Stop" : "Play"} size={28} disabled={!phrase.takes.length} active={playing === phrase.id} onclick={() => play(phrase.id, phrase.takes[0])}><Icon name={playing === phrase.id ? "pause" : "play"} size="xs" /></IconButton>
						<div class="phrase-text">
							<span class="p-ell strong">“{phrase.text}”</span>
							<span class="p-c2 p-sm p-ell">{phrase.from || (phrase.takes.length > 1 ? `${phrase.takes.length} takes, the best one first` : "One take")}</span>
						</div>
						<span class="wave" aria-hidden="true">{#each bars(phrase.id) as h, j (j)}<span class="bar" style:height="{h}%"></span>{/each}</span>
						<span class="p-c2 len">{phrase.length ?? ""}</span>
						<span class="p-chips takes" data-studio-takes title="{phrase.takes.length} {phrase.takes.length === 1 ? 'take' : 'takes'}">
							{#each phrase.takes as take, t (take)}<span class={["p-badge", t === 0 ? "accent" : "outline"]}>{takeName(take)}</span>{/each}
						</span>
						<span class={["p-sm until", phrase.expired ? "expired" : "p-c3"]}>
							{#if phrase.until}<span data-studio-until>{phrase.expired ? "ended" : "until"} {day(phrase.until)}</span>{:else}<span data-studio-used>used {phrase.used}×</span>{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/each}
	</section>
{/if}

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
	}
	.strong {
		font-weight: 600;
		color: var(--text);
	}
	.empty {
		margin: 0;
		padding: var(--s5) var(--s4);
		border: 1px dashed var(--line-strong);
		border-radius: var(--r-3);
	}
	.clips {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		align-items: start;
		gap: var(--s3);
	}
	.clip-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(152px, 1fr));
		gap: var(--s2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.clip {
		display: flex;
		flex-direction: column;
		width: 100%;
		padding: 0;
		overflow: hidden;
		border: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.clip.old {
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--warning) 60%, transparent);
	}
	.clip.chosen {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.clip-text {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		padding: var(--s1) var(--s2) var(--s2);
	}
	.clip-source {
		display: flex;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
	}
	.clip-source > .p-badge {
		flex: none;
	}
	.panel {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.panel-body {
		gap: var(--s2);
	}
	.panel-body p,
	.panel-body dd {
		margin: 0;
	}
	.panel-part {
		gap: var(--s2);
		padding: var(--s3);
		border-top: 1px solid var(--line);
	}
	.part-head {
		margin: 0;
		font-weight: 600;
	}
	.panel-actions {
		flex-wrap: wrap;
	}
	.voice {
		gap: var(--s2);
	}
	.voice-head {
		display: flex;
		align-items: center;
		gap: var(--s2);
		margin: var(--s2) 0 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.group-head {
		margin: var(--s1) 0 0;
		font-size: var(--text-md);
		font-weight: 600;
	}
	.group-head > .p-c3 {
		font-weight: 400;
	}
	.phrases {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.phrase {
		display: flex;
		align-items: center;
		gap: var(--s3);
		padding: var(--s2) var(--s3);
	}
	.phrase.playing {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.phrase-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.wave {
		display: flex;
		flex: none;
		align-items: center;
		gap: 1px;
		width: 112px;
		height: 20px;
	}
	.bar {
		width: 3px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--text-3) 60%, transparent);
	}
	.len {
		flex: none;
		width: 48px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.takes {
		flex: none;
		width: 160px;
	}
	.until {
		flex: none;
		width: 96px;
		text-align: right;
	}
	.until.expired {
		color: var(--danger-text);
	}
	@container studio (max-width: 1023px) {
		.clips {
			grid-template-columns: minmax(0, 1fr);
		}
		.panel {
			order: -1;
		}
	}
	@container studio (max-width: 767px) {
		.wave {
			display: none;
		}
	}
	@container studio (max-width: 639px) {
		.phrase {
			flex-wrap: wrap;
			gap: var(--s2);
		}
		.phrase-text {
			flex-basis: calc(100% - 44px);
		}
		.len {
			width: auto;
			text-align: left;
		}
		.takes {
			width: auto;
		}
		.until {
			width: auto;
			margin-left: auto;
		}
	}
</style>
