<script lang="ts">
	import type { Snippet } from "svelte";
	import { plural } from "../../src/format.ts";
	import AvatarStack from "../AvatarStack.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import ObjectChip from "../objects/ObjectChip.svelte";
	import ProjectTag from "../objects/ProjectTag.svelte";
	import type { Hue, ObjectType } from "../objects/types.ts";

	/**
	 * The head of a conversation in Chat: "# shed" (or a DM's people), its description, the objects it is linked to as
	 * chips, its members, who is here now, Pinned (with its count), Files in channel and the channel's ⋯ menu. A channel
	 * shared with a client says so under it ("Fjord Bikes can read this channel").
	 */
	interface Props {
		title: string;
		kind?: "channel" | "dm" | "agent";
		description?: string | null;
		/** The project's colour, for a project's channel. */
		hue?: number | null;
		links?: readonly { type: ObjectType; id?: string; title: string; href?: string }[];
		/** The project it is linked to, first of the linked chips. */
		project?: { key: string; name: string; hue: Hue } | null;
		members?: readonly { id: string; name: string }[];
		/** The people looking at it now (presence). */
		here?: readonly { id: string; name: string }[];
		pinned?: number;
		/** Who outside the org can read it: the client's name. */
		client?: string | null;
		/** The phone's back to the list. */
		onback?: () => void;
		onpinned?: (anchor: HTMLElement) => void;
		onfiles?: (anchor: HTMLElement) => void;
		onmembers?: (anchor: HTMLElement) => void;
		onmenu?: (anchor: HTMLElement) => void;
		/** More in the head's right side (the page's own buttons). */
		actions?: Snippet;
	}

	let { title, kind = "channel", description = null, hue = null, links = [], project = null, members = [], here = [], pinned = 0, client = null, onback, onpinned, onfiles, onmembers, onmenu, actions }: Props = $props();
	const count = $derived(plural(members.length, "member"));
</script>

<header class="head" data-channel-head>
	<div class="row">
		{#if onback}<IconButton label="Back to conversations" onclick={onback}><Icon name="arrow-left" size={16} /></IconButton>{/if}
		{#if hue}<span class="p-pdot p-hue{hue}" aria-hidden="true"></span>{/if}
		{#if kind === "agent"}<Icon name="bot" size={16} />{/if}
		<h1 class="title">{title}</h1>
		{#if description}<span class="desc p-c3" title={description}>{description}</span>{/if}
		<span class="grow"></span>
		{#if here.length}<span class="here p-c3" title={here.map((p) => p.name).join(", ")} data-here><span class="live" aria-hidden="true"></span>{here.length} here</span>{/if}
		{#if members.length && kind !== "agent"}
			<button type="button" class="members p-ib" aria-label={count} title={count} onclick={(e) => onmembers?.(e.currentTarget)}><AvatarStack people={[...members]} max={3} size={20} /><span class="p-c3 n">{count}</span></button>
		{/if}
		{#if onpinned}<button type="button" class="p-btn ghost sm" aria-label="Pinned, {pinned}" onclick={(e) => onpinned(e.currentTarget)} data-pinned><Icon name="pin" size={14} /><span class="p-num">{pinned}</span></button>{/if}
		{#if onfiles}<IconButton label="Files in channel" onclick={(e) => onfiles(e.currentTarget as HTMLElement)}><Icon name="paperclip" size={16} /></IconButton>{/if}
		{@render actions?.()}
		{#if onmenu}<IconButton label="Channel menu" haspopup="menu" onclick={(e) => onmenu(e.currentTarget as HTMLElement)}><Icon name="ellipsis" size={16} /></IconButton>{/if}
	</div>
	{#if links.length || project}
		<div class="links" aria-label="Linked">
			{#if project}<ProjectTag key={project.key} hue={project.hue} name={project.name} />{/if}
			{#each links as link (link.type + (link.id ?? link.title))}<ObjectChip type={link.type} id={link.id} title={link.title} href={link.href} />{/each}
		</div>
	{/if}
	{#if client}<div class="p-alert info client" role="note" data-client-banner><Icon name="eye" size={14} /><span>{client} can read this channel</span></div>{/if}
</header>

<style>
	@media (max-width: 599px) {
		.title, .desc { display: none; }
	}
	.head {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 16px;
		border-bottom: 1px solid var(--line);
		min-width: 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		min-height: 32px;
	}
	.title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		flex: none;
		max-width: 50%;
	}
	.desc {
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.grow {
		flex: 1;
	}
	.here {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.live {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--success);
	}
	.members {
		width: auto;
		gap: 6px;
		padding: 0 6px;
	}
	.n {
		white-space: nowrap;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.client {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	@media (max-width: 639px) {
		.desc,
		.n {
			display: none;
		}
		.title {
			max-width: none;
			flex: 1;
		}
		.grow {
			display: none;
		}
	}
</style>
