<script lang="ts">
	/*
	 * The item's Details tab: its description in full, its fields (status, priority, assignee, due date, labels,
	 * repositories, who made it and when), and all that is attached to it: chats, automations, files, what the agent was
	 * given, pull requests, sub-items. Stateless: everything is `ItemDetailState`'s.
	 */
	import { formatBytes, timeAgo } from "@yard/shared";
	import { AgentMark, agentMarkFor, agentName, Badge, EmptyState, Icon, Select } from "@yard/shared/ui";
	import type { ItemPriority } from "@yard/shared/item";
	import { scopeOf } from "#lib/files/scope.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { PRIORITY_MARKS, STATUS_MARKS, stateWords } from "./format.ts";
	import ItemDescription from "./ItemDescription.svelte";
	import type { ItemDetailState } from "./item-detail.svelte.ts";
	import ItemLabelsPicker from "./ItemLabelsPicker.svelte";
	import ItemReposPicker from "./ItemReposPicker.svelte";
	import ItemStatusIcon from "./ItemStatusIcon.svelte";

	interface Props {
		detail: ItemDetailState;
		org: string;
		scope: string;
	}

	let { detail, org, scope }: Props = $props();

	const shell = getShellState();
	const page = $derived(detail.item);
	const item = $derived(page.item);
	const box = $derived(page.container);
	const locked = $derived(page.deleted);
	const own = $derived(detail.own ? scopeOf(detail.own) : scope);
	const chats = $derived(detail.agentSide.attached);
	const context = $derived(box?.context ?? []);
	const files = $derived(box?.attachments ?? []);
	const children = $derived(page.detail?.children ?? []);
	const nothing = $derived(!chats.length && !detail.automation && !context.length && !files.length && !children.length && !detail.prs.length);
	const people = $derived([{ value: "", label: "Nobody" }, ...detail.people.map((p) => ({ value: p.id, label: p.id === detail.me ? `${p.name} (you)` : p.name }))]);
	const priorities = Object.entries(PRIORITY_MARKS).map(([value, mark]) => ({ value, label: mark.label }));
</script>

{#snippet head(label: string, count: number)}
	<h3 class="p-field-label">{label} <span class="p-c3">{count}</span></h3>
{/snippet}

<div class="scroll">
	{#if item}
		<div class="details" data-item-details>
			<div class="main">
				<ItemDescription description={detail.description} open fileHref={detail.fileHref} textHref={detail.textHref} fileSrc={detail.fileSrc} place={{ org, scope }} />

				<section class="sec" data-item-attached>
					<h2 class="h">Attached</h2>
					{#if nothing}
						<EmptyState title="Nothing attached yet" icon="paperclip">Chats, automations, files and docs that belong to this task show here.</EmptyState>
					{/if}
					{#if chats.length}
						{@render head("Chats", chats.length)}
						{#each chats as c (c.id)}
							<a class="p-row row" href={`/${org}/chat/agent/${c.id}`} data-item-chat={c.id}>
								{#if c.provider}<AgentMark {...agentMarkFor(c.provider)} size="sm" />{:else}<Icon name="message-square" class="p-i" />{/if}
								<span class="p-ell grow">{c.title}</span>
								<span class="p-c3">{c.working ? (c.step ?? "Working") : `${c.owner?.name ?? "Someone"} · ${timeAgo(c.lastActivityAt)}`}</span>
							</a>
						{/each}
					{/if}
					{#if detail.automation}
						{@render head("Automation", 1)}
						<a class="p-row row" href={`/${org}/${own}/automations/${encodeURIComponent(detail.automation.id)}`}>
							<Icon name="workflow" class="p-i" /><span class="p-ell grow">{detail.automation.title}</span>
							<Badge tone={detail.automation.enabled ? "success" : "warning"}>{detail.automation.enabled ? "On" : "Off"}</Badge>
						</a>
					{/if}
					{#if detail.prs.length}
						{@render head("Pull requests", detail.prs.length)}
						{#each detail.prs as pr (pr.url)}
							<a class="p-row row" href={pr.url} target="_blank" rel="noreferrer"><Icon name="git-pull-request" class="p-i" /><span class="p-ell grow">{pr.repo} #{pr.number}</span><span class="p-c3">{pr.state}</span></a>
						{/each}
					{/if}
					{#if context.length}
						{@render head("Given to the agent", context.length)}
						{#each context as c (c.key)}
							<div class="p-row row"><Icon name="layers" class="p-i" /><span class="p-ell grow">{c.title}</span><span class="p-c3">{c.kind}</span></div>
						{/each}
					{/if}
					{#if files.length}
						{@render head("Files", files.length)}
						{#each files as f (f.id)}
							{@const href = detail.fileHref(f.path)}
							<svelte:element this={href ? "a" : "div"} class="p-row row" {href}><Icon name="paperclip" class="p-i" /><span class="p-ell grow">{f.name}</span><span class="p-c3 p-num">{formatBytes(f.size, "–")}</span></svelte:element>
						{/each}
					{/if}
					{#if children.length}
						{@render head("Sub-items", children.length)}
						{#each children as c (c.id)}
							<a class="p-row row" href={detail.childHref(c.key)}><ItemStatusIcon status={c.status} /><span class="p-mono p-c3">{c.key}</span><span class="p-ell grow">{c.title}</span></a>
						{/each}
					{/if}
				</section>
			</div>

			<aside class="side" aria-label="Fields">
				<dl>
					<dt>Status</dt>
					<dd><ItemStatusIcon status={item.status} /> {STATUS_MARKS[item.status].label} <span class="p-c3">{stateWords(item)}</span></dd>
					<dt>Assigned to</dt>
					<dd><Select size="sm" full label="Assigned to" hideLabel value={item.assigneeUserId ?? ""} options={people} placeholder="Nobody" disabled={locked} onchange={(v) => void detail.set({ assigneeUserId: v || null })} /></dd>
					<dt>Priority</dt>
					<dd><Select size="sm" full label="Priority" hideLabel value={item.priority} options={priorities} disabled={locked} onchange={(v) => void detail.set({ priority: v as ItemPriority })} /></dd>
					<dt>Due</dt>
					<dd><input class="p-input sm" type="date" aria-label="Due" value={item.dueOn ?? ""} disabled={locked} onchange={(e) => void detail.set({ dueOn: e.currentTarget.value || null })} /></dd>
					<dt>Labels</dt>
					<dd><ItemLabelsPicker labels={detail.labels} /></dd>
					<dt>Repositories</dt>
					<dd><ItemReposPicker repos={detail.repos} org={shell?.org?.id ?? ""} /></dd>
					{#if detail.own}<dt>Project</dt><dd><a class="p-link" href={`/${org}/${own}`}>{detail.own.name}</a></dd>{/if}
					{#if box?.agent.provider}<dt>Agent</dt><dd><AgentMark {...agentMarkFor(box.agent.provider)} size="sm" /> {agentName(box.agent.provider)}{#if box.agent.model}<span class="p-c3">{box.agent.model}</span>{/if}</dd>{/if}
					{#if box}
						{#each box.repos.filter((r) => r.branch) as r (r.linkId)}<dt>Branch</dt><dd class="p-mono">{r.branch}</dd>{/each}
					{/if}
					{#if box?.createdBy}<dt>Asked by</dt><dd>{box.createdBy.name}</dd>{/if}
					{#if item.blockedBy?.length}<dt>Blocked by</dt><dd>{#each item.blockedBy as b (b.id)}<a class="p-link" href={detail.childHref(b.key)}>{b.key}</a>{/each}</dd>{/if}
					<dt>Made</dt>
					<dd title={new Date(item.createdAt).toLocaleString()}>{timeAgo(item.createdAt)}</dd>
					<dt>Updated</dt>
					<dd title={new Date(item.updatedAt).toLocaleString()}>{timeAgo(item.updatedAt)}</dd>
				</dl>
			</aside>
		</div>
	{/if}
</div>

<style>
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		container-type: inline-size;
	}
	.details {
		display: grid;
		gap: var(--s4);
		max-width: 1100px;
		padding: var(--s3);
	}
	@container (min-width: 720px) {
		.details {
			grid-template-columns: minmax(0, 1fr) 280px;
		}
	}
	.main,
	.sec {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
		min-width: 0;
	}
	.main {
		gap: var(--s4);
	}
	.h {
		margin: 0;
		font-size: var(--text-md);
		font-weight: 500;
	}
	h3 {
		margin: var(--s2) 0 0;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--s2);
		color: inherit;
		text-decoration: none;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	dl {
		display: grid;
		grid-template-columns: 88px minmax(0, 1fr);
		align-items: center;
		gap: var(--s2);
		margin: 0;
	}
	dt {
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	dd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
		min-width: 0;
		margin: 0;
		overflow-wrap: anywhere;
	}
</style>
