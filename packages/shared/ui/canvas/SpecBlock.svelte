<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		/** The spec's first heading. Empty: nothing was written yet. */
		title: string;
		/** The first paragraph under the title. */
		paragraph?: string;
		/** Where its first picture loads from. */
		image?: { src: string; alt: string } | null;
		/** "3 linked blocks, 4 criteria, 1 image"; empty when it holds none of them. */
		counts?: string;
		/** The project made from it and its status word; null while it is a draft with no project. */
		project?: { label: string; tone: StatusTone } | null;
		/** The project's spec is still being read. */
		loading?: boolean;
		/** Why the project's spec cannot be shown ("The runner is offline."). */
		error?: string | null;
		/** The person may make a project from it. Without it the footer only says the state. */
		canEdit?: boolean;
		/** "Write spec" was pressed and the project is being made. */
		busy?: boolean;
		/** Opens the whole spec. */
		onopen?: () => void;
		/** "Write spec": makes the project. Offered while there is none. */
		onwrite?: () => void;
		/** "Open project". Offered once there is one. */
		onproject?: () => void;
	}

	let { title, paragraph = "", image = null, counts = "", project = null, loading = false, error = null, canEdit = false, busy = false, onopen, onwrite, onproject }: Props = $props();

	const empty = $derived(!title && !paragraph && !image);
	/** A picture that does not load (deleted, still uploading) leaves no hole. */
	let broken = $state(false);
	$effect(() => {
		void image?.src;
		broken = false;
	});
</script>

<!-- One document on the board: what it is about, how much it holds, and the one next step in its footer. -->
<div class="flex h-full min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg" data-spec-block data-spec-project={project ? project.label : undefined}>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden px-[14px] pb-3 pt-3">
		<div class="flex min-w-0 flex-none items-center gap-2">
			<Icon name="file-text" size={16} class="flex-none text-(--text-2)" />
			<Tag>Spec</Tag>
			{#if project}<Status label={project.label} tone={project.tone} />{:else}<Status label="Draft" tone="neutral" />{/if}
			<span class="min-w-0 flex-1"></span>
			{#if onopen}
				<button type="button" class="grid size-7 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Open the spec" title="Open the spec" data-nodrag data-spec-open onclick={() => onopen()}>
					<Icon name="maximize-2" size={16} />
				</button>
			{/if}
		</div>
		{#if loading}
			<div class="flex flex-col gap-2 py-1" aria-busy="true" data-spec-loading>
				<Skeleton width="70%" /><Skeleton width="92%" /><Skeleton width="54%" />
			</div>
		{:else if error}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-error>{error}</p>
		{:else if empty}
			<div class="flex flex-col gap-1 text-(--text-2)" data-spec-empty>
				<span class="text-(length:--text-md)/(--lh) font-semibold">Untitled spec</span>
				<span class="text-(length:--text-sm)/(--lh)">Nothing written yet. Open it to say what should be built.</span>
			</div>
		{:else}
			<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold text-fg" data-spec-title>{title || "Untitled spec"}</span>
			{#if paragraph}<p class="m-0 line-clamp-3 min-w-0 break-words text-(length:--text-sm)/(--lh) text-fg" data-spec-paragraph>{paragraph}</p>{/if}
			{#if image && !broken}
				<img src={image.src} alt={image.alt} draggable="false" class="max-h-[160px] w-full flex-none rounded-(--r-2) border border-line bg-(--panel) object-cover" data-spec-image onerror={() => (broken = true)} />
			{/if}
		{/if}
		{#if counts && !loading}<span class="mt-auto flex-none pt-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-counts>{counts}</span>{/if}
	</div>
	<div class="flex min-w-0 flex-none items-center gap-2 border-t border-line bg-(--panel) px-[14px] py-2" data-spec-footer>
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-state>{project ? project.label : "No project yet"}</span>
		{#if project}
			<span class="flex-none" data-nodrag><Button variant="secondary" size="sm" onclick={() => onproject?.()}>Open project</Button></span>
		{:else if canEdit}
			<span class="flex-none" data-nodrag><Button variant="secondary" size="sm" loading={busy} disabled={busy} onclick={() => onwrite?.()}>Write spec</Button></span>
		{/if}
	</div>
</div>
