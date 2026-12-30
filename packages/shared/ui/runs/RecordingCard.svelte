<script lang="ts" module>
	export interface RecordingComment {
		id: string;
		/** Seconds into the video. */
		at: number;
		author: string;
		text: string;
	}

	/** `75` → "1:15". */
	export function timecode(seconds: number): string {
		const s = Math.max(0, Math.floor(seconds));
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
	}
</script>

<script lang="ts">
	// A video an agent or a person recorded (W13, `yard-shot --record`), on an item's Outputs tab: the player and its
	// comments, each at a time in it. A comment's time seeks the video; "Comment at 0:12" pauses there and writes one.
	// Where the player is and what is being typed are the card's own; the comments come from the host.
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		src: string;
		title: string;
		/** "2 min ago". */
		at?: string | null;
		comments?: RecordingComment[];
		/** Comments can be written. */
		canComment?: boolean;
		busy?: boolean;
		oncomment?: (at: number, text: string) => void;
		/** Where the file opens (Files). */
		href?: string | null;
		class?: string;
	}

	let { src, title, at = null, comments = [], canComment = false, busy = false, oncomment, href = null, class: klass = "" }: Props = $props();

	let video = $state<HTMLVideoElement>(); // ui-state: the player element, to seek it
	let now = $state(0); // ui-state: where the player is
	let duration = $state(0); // ui-state: how long the video is, once its metadata loaded
	let writing = $state<number | null>(null); // ui-state: the time a comment is being written at
	let draft = $state(""); // ui-state: the comment being typed

	const sorted = $derived([...comments].sort((a, b) => a.at - b.at));

	function seek(t: number) {
		if (!video) return;
		video.currentTime = t;
		video.pause();
	}
	function start() {
		video?.pause();
		writing = now;
		draft = "";
	}
	function send() {
		const text = draft.trim();
		if (!text || writing === null) return;
		oncomment?.(writing, text);
		writing = null;
		draft = "";
	}
</script>

<section class="p-card {klass}" aria-label="Recording {title}" data-output-recording>
	<header class="p-card-head">
		<Icon name="video" size={14} />
		<b class="ell">{title}</b>
		{#if at}<span class="p-c3">{at}</span>{/if}
		{#if href}<a class="p-link end" {href}>Open in Files</a>{/if}
	</header>
	<div class="p-card-body body">
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={video} {src} controls preload="metadata" bind:currentTime={now} bind:duration></video>
		{#if duration > 0 && sorted.length}
			<div class="marks" aria-hidden="true">
				{#each sorted as c (c.id)}<span class="mark" style:left="{Math.min(100, (c.at / duration) * 100)}%"></span>{/each}
			</div>
		{/if}
		{#if canComment && oncomment}
			{#if writing === null}
				<Button size="sm" variant="ghost" icon="message-square" onclick={start}>Comment at {timecode(now)}</Button>
			{:else}
				<form
					class="write"
					onsubmit={(e) => {
						e.preventDefault();
						send();
					}}
				>
					<span class="p-badge mono">{timecode(writing)}</span>
					<input class="p-input" aria-label="Comment at {timecode(writing)}" placeholder="What happens here?" bind:value={draft} />
					<Button size="sm" variant="primary" type="submit" loading={busy} disabled={!draft.trim()}>Comment</Button>
					<Button size="sm" variant="ghost" onclick={() => (writing = null)}>Cancel</Button>
				</form>
			{/if}
		{/if}
		{#if sorted.length}
			<ul class="comments">
				{#each sorted as c (c.id)}
					<li class="p-row">
						<button type="button" class="p-badge mono time" title="Play from {timecode(c.at)}" onclick={() => seek(c.at)}>{timecode(c.at)}</button>
						<b>{c.author}</b>
						<span class="text">{c.text}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</section>

<style>
	.end {
		margin-left: auto;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	video {
		display: block;
		width: 100%;
		max-height: 60vh;
		border-radius: var(--r-2);
		background: var(--sunken);
	}
	.marks {
		position: relative;
		height: 4px;
		margin: 0 var(--s2);
	}
	.mark {
		position: absolute;
		top: 0;
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: var(--accent-text);
		transform: translateX(-2px);
	}
	.write {
		display: flex;
		gap: var(--s2);
		align-items: center;
	}
	.write input {
		flex: 1;
		min-width: 0;
	}
	.comments {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.comments .text {
		flex: 1;
		min-width: 0;
	}
	.mono {
		font-family: var(--font-mono);
	}
	.time {
		border: none;
		cursor: pointer;
	}
	.ell {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
