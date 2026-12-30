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

<div class="flex flex-wrap items-center gap-1.5">
	{#each filters as f (f.value)}
		<Button variant="secondary" size="sm" class="rounded-full" pressed={studio.filter === f.value} onclick={() => (studio.filter = f.value)} data-studio-filter={f.value}>{f.label} <span class="text-fg-muted">{f.count}</span></Button>
	{/each}
	<span class="flex-1"></span>
	{#if outdated && studio.newest && studio.filter !== "voice"}
		<span class="inline-flex h-7 items-center gap-1.5 rounded-full border border-line px-3 text-small text-warn-text"><span class="size-1.5 rounded-full bg-current"></span>Older than {studio.newest} · {outdated}</span>
	{/if}
</div>

{#if studio.filter !== "voice" && (studio.filter !== "all" || studio.clips.length || !studio.phrases.length)}
	<section class="grid grid-cols-[minmax(0,1fr)_20rem] items-start gap-3 max-lg:grid-cols-1" data-studio-clips>
		{#if !studio.shown.length}
			<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted">{none[studio.filter]}</p>
		{:else}
			<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 p-0">
				{#each studio.shown as c (c.id)}
					{@const project = studio.project(c.source.project_id)}
					<li data-studio-clip={c.id} data-outdated={c.outdated ? "" : undefined}>
						<button type="button" class={["flex w-full flex-col overflow-hidden rounded-card border bg-bg p-0 text-left", c.id === clip?.id ? "border-2 border-accent" : c.outdated ? "border-2 border-warn/60" : "border-line"]} aria-pressed={c.id === clip?.id} onclick={() => (studio.clipId = c.id)}>
							<StudioPoster id={c.id} src={c.file ? studio.session.fileUrl(c.file) : null} file={c.file} length={c.length} badge={c.outdated ? "Old build" : null} badgeTone="warn" aspect={16 / 9} />
							<span class="flex flex-col gap-1 px-2 py-1.5">
								<span class="truncate text-body font-semibold text-fg">{c.title}</span>
								<span class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted" data-studio-source>
									{#if c.source.build}<span class={["flex-none rounded-control px-1.5", c.outdated ? "bg-warn-bg text-warn-text" : "bg-ok-bg text-ok-text"]}>{c.source.build}</span>{:else}<span class="flex-none rounded-control bg-surface px-1.5">uploaded</span>{/if}
									<span class="truncate">{project?.title ?? (c.source.project_id ? "Closed project" : c.source.captured_by ? `by ${c.source.captured_by}` : "")}</span>
								</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
			{#if clip}
				{@const project = studio.project(clip.source.project_id)}
				<aside class="flex flex-col overflow-hidden rounded-card border border-line bg-bg max-lg:order-first" data-studio-clip-panel={clip.id}>
					<StudioPoster id={clip.id} src={clip.file ? studio.session.fileUrl(clip.file) : null} file={clip.file} length={clip.length} badge={clip.outdated ? "Old build" : null} badgeTone="warn" />
					<div class="flex flex-col gap-2 p-3">
						<span class="text-body font-semibold">{clip.title}</span>
						<dl class="m-0 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-body">
							<dt class="text-fg-muted">{clip.source.build ? "Build" : "Added"}</dt><dd class="m-0">{#if clip.source.build}<span class={["rounded-control px-1.5", clip.outdated ? "bg-warn-bg text-warn-text" : "bg-ok-bg text-ok-text"]}>{clip.source.build}</span> · {/if}{day(clip.capturedAt)}</dd>
							{#if clip.source.commit}<dt class="text-fg-muted">Commit</dt><dd class="m-0 truncate font-mono text-small leading-6">{short(clip.source.commit)}</dd>{/if}
							<dt class="text-fg-muted">Project</dt><dd class="m-0 truncate">{project?.title ?? (clip.source.project_id ? "A closed project" : "None")}</dd>
							{#if clip.source.captured_by}<dt class="text-fg-muted">Captured</dt><dd class="m-0 truncate">by {clip.source.captured_by}</dd>{/if}
							{#if clip.source.recipe}<dt class="text-fg-muted">Recipe</dt><dd class="m-0">{clip.source.recipe}</dd>{/if}
						</dl>
						{#if clip.note}<p class="m-0 text-body text-fg-muted">{clip.note}</p>{/if}
					</div>
					{#if clip.usedIn.length}
						<div class="flex flex-col gap-1.5 border-t border-line p-3">
							<h3 class="m-0 text-small font-semibold text-fg-muted">Used in</h3>
							<div class="flex flex-wrap gap-1">
								{#each clip.usedIn as key (key)}
									{@const v = studio.videos.find((x) => x.id === key) ?? studio.videos.find((x) => x.outputs.some((o) => o.id === key))}
									{@const o = v?.outputs.find((x) => x.id === key)}
									<span class={["rounded-control px-1.5 text-body", v && v.state !== "done" ? "bg-warn-bg text-warn-text" : "bg-surface text-fg-muted"]}>{v ? (o ? `${v.title} · ${o.title}` : v.title) : key}{v?.state === "done" ? " published" : ""}</span>
								{/each}
							</div>
						</div>
					{/if}
					{#if clip.outdated && studio.canEdit}
						<div class="flex flex-wrap gap-1.5 border-t border-line p-3">
							<Button variant="primary" size="sm" onclick={() => studio.ask(`Re-capture “${clip.title}” on ${studio.newest}${clip.source.recipe ? ` with its recipe (${clip.source.recipe})` : ""}, with the same trim and crop, and swap it in every unpublished video that uses it.`)}><span class="inline-flex items-center gap-1" data-studio-recapture><Icon name="refresh-cw" size={14} />Re-capture on {studio.newest}</span></Button>
							<Button variant="secondary" size="sm" loading={studio.busy === clip.id} onclick={() => void studio.keepClip(clip.id)}><span data-studio-keep>Keep as is</span></Button>
						</div>
					{/if}
				</aside>
			{/if}
		{/if}
	</section>
{/if}

{#if studio.filter === "all" || studio.filter === "voice"}
	<section class="flex flex-col gap-2" data-studio-voice>
		{#if studio.filter === "all"}<h2 class="m-0 mt-2 text-body font-semibold">Voice library</h2>{/if}
		{#if !studio.phrases.length}
			<p class="m-0 rounded-card border border-dashed border-line-strong px-4 py-6 text-body text-fg-muted">No phrases yet. Keep takes like “Wishlist it now on Steam” so short outros don't need a new recording.</p>
		{/if}
		{#each groups as group (group.name)}
			<h3 class="m-0 mt-1 text-body font-semibold text-fg-muted">{group.name} <span class="font-normal">· {group.phrases.length}</span></h3>
			<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
				{#each group.phrases as phrase (phrase.id)}
					<li class={["flex items-center gap-3 rounded-card border bg-bg px-3 py-2 max-sm:flex-wrap", playing === phrase.id ? "border-accent" : "border-line"]} data-studio-phrase={phrase.id}>
						<IconButton label={playing === phrase.id ? "Stop" : "Play"} size={28} disabled={!phrase.takes.length} active={playing === phrase.id} onclick={() => play(phrase.id, phrase.takes[0])}><Icon name="play" size={12} /></IconButton>
						<div class="flex min-w-0 flex-1 flex-col">
							<span class="truncate text-body font-semibold">“{phrase.text}”</span>
							<span class="truncate text-small text-fg-muted">{phrase.from || (phrase.takes.length > 1 ? `${phrase.takes.length} takes, the best one first` : "One take")}</span>
						</div>
						<span class="flex h-5 w-28 flex-none items-center gap-px max-md:hidden" aria-hidden="true">{#each bars(phrase.id) as h, j (j)}<span class="w-[3px] rounded-full bg-fg-muted/50" style:height="{h}%"></span>{/each}</span>
						<span class="w-12 flex-none text-right text-body text-fg-muted">{phrase.length ?? ""}</span>
						<span class="flex w-40 flex-none flex-wrap gap-1 max-sm:w-auto" data-studio-takes title="{phrase.takes.length} {phrase.takes.length === 1 ? 'take' : 'takes'}">
							{#each phrase.takes as take, t (take)}<span class={["rounded-control border px-1.5 text-small leading-5", t === 0 ? "border-accent/40 bg-accent-subtle font-semibold text-accent-text" : "border-line text-fg-muted"]}>{takeName(take)}</span>{/each}
						</span>
						<span class={["w-24 flex-none text-right text-small", phrase.expired ? "text-danger-text" : "text-fg-muted"]}>
							{#if phrase.until}<span data-studio-until>{phrase.expired ? "ended" : "until"} {day(phrase.until)}</span>{:else}<span data-studio-used>used {phrase.used}×</span>{/if}
						</span>

					</li>
				{/each}
			</ul>
		{/each}
	</section>
{/if}
