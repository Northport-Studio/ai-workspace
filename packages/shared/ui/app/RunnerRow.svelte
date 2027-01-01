<script lang="ts" module>
	export type RunnerKind = "official" | "official-pro" | "org" | "personal";

	/** The tags that say what kind of runner it is: the one wording for runners everywhere. */
	export const RUNNER_KIND_TAGS: Record<RunnerKind, string[]> = { official: ["Official"], "official-pro": ["Official", "Pro"], org: ["Organization"], personal: ["Personal"] };
	/** The same in one word, for a select or a sentence. */
	export const runnerKindLabel = (kind: RunnerKind): string => RUNNER_KIND_TAGS[kind].join(" ");
	const KIND_ICON = { official: "globe", "official-pro": "globe", org: "server", personal: "user" } as const satisfies Record<RunnerKind, string>;
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

	interface Props {
		name: string;
		kind: RunnerKind;
		/** Whose it is, for a personal runner: a tag after the kind (`Personal`, `Alex`). */
		owner?: string;
		/** Hardware line, e.g. `Linux, 32 CPU, 128 GB, RTX 4090`. */
		spec: string;
		/** Number of workspaces hosted on this runner. */
		workspaces: number;
		online: boolean;
		/** When it was last heard from, in words (`2m ago`). Shown under "Offline". */
		lastSeen?: string;
		/** Something to act on, shown under the hardware line: `Update available: 0.2.0. Run yard-runner update.` */
		notice?: string;
		/** The runner was deployed from an older `runner-compose.yml`: what to do, and where the new file is. */
		compose?: { text: string; href?: string };
		/** Why the runner cannot start workspaces (a data directory Docker cannot see), in red under the row. */
		problem?: string;
		/** The machine is below what agents need (`belowMinimum` in sizing.ts): a warning, nothing is blocked. */
		warning?: string;
		/** Hosting is on: where its apps get addresses (`apps.example.com`, `yrd.sh`), or empty while there is none yet. */
		hosting?: string;
		/** It hosts apps only and takes no workspaces. */
		hostingOnly?: boolean;
		/** It is the public edge. */
		edge?: boolean;
		/**
		 * The org vault (decision 22): it holds it (and opened the key), it has the key but did not open it, its approved
		 * grant waits for a key, or it waits for an admin.
		 */
		vault?: "holder" | "unloaded" | "waiting" | "pending";
		/** Says the vault state in other words (e.g. that the runner is offline); the tag's state stays `vault`. */
		vaultLabel?: string;
		/** Why the vault key did not reach this runner or did not open on it, under the row: `nps could not share the key: …`. */
		vaultProblem?: string;
		/** Menu or actions at the end of the row. */
		trailing?: Snippet;
		/**
		 * `card`: a panel of its own (the admin list). `item`: a row of a list (the Runners panel, pickers, workspace
		 * settings, the Needs card), with the kind's icon, the name in mono and the spec under it.
		 */
		variant?: "card" | "item";
		/** `item`: after the spec, what it is to this place ("home", "for this project only"). */
		note?: string;
		/** `item`: the whole row opens this (its settings), with a chevron at the end. */
		href?: string;
		/** `item`: hide the online state (official runners, which are always there). */
		hideState?: boolean;
	}

	let { name, kind, owner, spec, workspaces, online, lastSeen, notice, compose, problem, warning, hosting, hostingOnly = false, edge = false, vault, vaultLabel, vaultProblem, trailing, variant = "card", note, href, hideState = false }: Props = $props();

	const VAULT: Record<"holder" | "unloaded" | "waiting" | "pending", string> = { holder: "Vault", unloaded: "Vault · not loaded", waiting: "Vault · waiting for a key", pending: "No vault access" };

	const KINDS = RUNNER_KIND_TAGS;
</script>

{#snippet itemBody()}
	<span class="grid size-8 flex-none place-items-center rounded-(--r-2) border border-line bg-bg-subtle text-(--text-2)" aria-hidden="true"><Icon name={KIND_ICON[kind]} size={16} /></span>
	<span class="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
		<span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
			<span class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) font-semibold text-fg">{name}</span>
			{#each KINDS[kind] as tag (tag)}<Tag>{tag}</Tag>{/each}
			{#if owner}<Tag>{owner}</Tag>{/if}
			{#if vault}<span data-runner-vault={vault}><Tag>{vaultLabel ?? VAULT[vault]}</Tag></span>{/if}
		</span>
		<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2) [overflow-wrap:anywhere]">{!online && lastSeen ? `Seen ${lastSeen} · ` : ""}{spec}{note ? ` · ${note}` : ""}</span>
		{#if notice}<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-runner-notice>{notice}</span>{/if}
		{#if vaultProblem}<span class="flex items-start gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text" data-runner-vault-problem><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{vaultProblem}</span>{/if}
		{#if warning}<span class="flex items-start gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text" data-runner-warning><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{warning}</span>{/if}
		{#if problem}<span role="alert" class="mt-1 rounded-(--r-2) border border-danger bg-danger-bg px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-danger-text" data-runner-problem>{problem}</span>{/if}
	</span>
	{#if !hideState}<span class="flex-none" data-runner-state><Status variant="plain" label={online ? "Online" : "Offline"} tone={online ? "ok" : "neutral"} /></span>{/if}
{/snippet}

{#if variant === "item"}
	<div class="flex min-h-[56px] items-center gap-3 px-3 py-2" data-runner={name} data-online={online} data-runner-item>
		{#if href}
			<a {href} class="-my-2 -ml-3 flex min-w-0 flex-1 items-center gap-3 rounded-(--r-2) py-2 pl-3 text-fg no-underline hover:bg-(--hover)">{@render itemBody()}<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" /></a>
		{:else}
			{@render itemBody()}
		{/if}
		{@render trailing?.()}
	</div>
{:else}
<div class="flex flex-wrap items-center gap-4 p-card px-4 py-3.5" data-runner={name} data-online={online}>
	<div class="flex min-w-[200px] flex-1 flex-col gap-1">
		<div class="flex flex-wrap items-center gap-2">
			<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold text-fg">{name}</span>
			{#each KINDS[kind] as tag (tag)}<Tag>{tag}</Tag>{/each}
			{#if owner}<Tag>{owner}</Tag>{/if}
			{#if edge}<Tag>Public edge</Tag>{:else if hosting !== undefined}<span data-runner-hosting={hosting}><Tag>{hosting ? `Hosting · ${hosting}` : "Hosting"}</Tag></span>{/if}
			{#if hostingOnly && !edge}<Tag>Hosting only</Tag>{/if}
			{#if vault}<span data-runner-vault={vault}><Tag>{vaultLabel ?? VAULT[vault]}</Tag></span>{/if}
		</div>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{spec}</span>
		{#if notice}<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-runner-notice>{notice}</span>{/if}
		{#if compose}
			<span class="text-(length:--text-sm)/(--lh) text-warn-text" data-runner-compose-notice>
				{compose.text}{#if compose.href}. <a class="text-accent-text underline-offset-2 hover:underline" href={compose.href} target="_blank" rel="noreferrer">Get the new file</a>{/if}
			</span>
		{/if}
		{#if vaultProblem}<span class="flex items-start gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text" data-runner-vault-problem><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{vaultProblem}</span>{/if}
		{#if warning}<span class="flex items-start gap-1.5 text-(length:--text-sm)/(--lh) text-warn-text" data-runner-warning><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{warning}</span>{/if}
		{#if problem}<span role="alert" class="mt-1 rounded-(--r-2) border border-danger bg-danger-bg px-2.5 py-1.5 text-(length:--text-sm)/(--lh) text-danger-text" data-runner-problem>{problem}</span>{/if}
	</div>
	{#if (!hostingOnly && !edge) || workspaces > 0}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{workspaces} {workspaces === 1 ? "workspace" : "workspaces"}</span>{/if}
	<span class="flex flex-col items-end gap-0.5" data-runner-state>
		<Status variant="plain" label={online ? "Online" : "Offline"} tone={online ? "ok" : "danger"} />
		{#if !online && lastSeen}<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-seen>Seen {lastSeen}</span>{/if}
	</span>
	{@render trailing?.()}
</div>
{/if}
