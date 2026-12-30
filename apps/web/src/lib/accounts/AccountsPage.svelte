<script lang="ts">
	/*
	 * AI accounts: every agent account the person signed in to, with the 5-hour and weekly bars its CLI last reported and
	 * when it resets; the chats waiting for a limit with Resume now and Move to…; a tip when one helps. "Sign in to
	 * another account" opens the same sign-in and key dialogs as Settings → Agents.
	 */
	import { AgentLogo, Banner, Button, Icon, Menu, MenuItem, PageHeader, Spinner } from "@yard/shared/ui";
	import AgentDialogs from "#lib/chat/AgentDialogs.svelte";
	import type { AccountsState } from "./accounts.svelte.ts";

	interface Props {
		accounts: AccountsState;
		/** The organization's Runners page: a sign-in runs on one of its runners. */
		runnersHref: string;
		oncopy: (text: string) => void;
	}

	let { accounts, runnersHref, oncopy }: Props = $props();

	const rows = $derived(accounts.rows);
	const waiting = $derived(accounts.waiting);
	const tip = $derived(accounts.tip);
	const agents = $derived(accounts.agents);

	let addAnchor = $state<HTMLElement | null>(null); // ui-state: the menu hangs from the header button

	const ROW = "grid items-center gap-4 border-b border-line px-[18px] py-4 last:border-b-0";
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="accounts">
	<PageHeader variant="bar" bold title="AI accounts">
		{#snippet action()}
			<div bind:this={addAnchor} class="flex-none">
				<Button variant="secondary" size="sm" disabled={!agents.catalog.length || agents.busy} onclick={() => (accounts.addOpen = !accounts.addOpen)}><span class="inline-flex items-center gap-1.5" data-accounts-add><Icon name="plus" size={14} />Sign in to another account</span></Button>
			</div>
		{/snippet}
	</PageHeader>
	{#if accounts.addOpen}
		<Menu anchor={addAnchor} placement="bottom-end" width={240} label="Sign in to another account" onclose={() => (accounts.addOpen = false)}>
			{#each agents.accountAgents as agent (agent.provider)}
				<MenuItem onselect={() => accounts.add(agent.provider)}><span class="inline-flex items-center gap-2"><AgentLogo provider={agent.provider} size={16} />{agent.name}</span></MenuItem>
			{/each}
		</Menu>
	{/if}

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1080px] flex-col px-10 pb-16 pt-10 max-sm:px-4 max-sm:pt-4">
			<h1 class="m-0 text-h1 font-normal max-sm:text-h2">Your AI accounts</h1>
			<p class="m-0 mt-1.5 text-(length:--text-md)/(--lh) text-(--text-2)">Every Claude Code, Codex and Cursor account you signed in to, with how much each has left. New work goes to the first one with room.</p>

			<h2 class="m-0 mb-3 mt-10 text-h3 font-normal">Accounts</h2>
			{#if accounts.error && !accounts.loaded}
				<Banner tone="red">{accounts.error}</Banner>
			{:else if !accounts.loaded}
				<div class="flex justify-center py-6"><Spinner size={14} /></div>
			{:else if !rows.length}
				<div class="flex items-center justify-between gap-4 rounded-card border border-line px-[18px] py-6 max-sm:flex-col max-sm:items-start" data-accounts-empty>
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">No accounts yet. Sign in to Claude Code, Codex or Cursor once, or paste an API key: chats and projects then run with your account.</p>
					<Button variant="primary" size="sm" disabled={!agents.catalog.length} onclick={() => (accounts.addOpen = true)}>Sign in</Button>
				</div>
			{:else}
				{#if accounts.error}<Banner tone="amber">{accounts.error}</Banner>{/if}
				<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-accounts-list>
					{#each rows as row (row.id)}
						<li class={[ROW, "grid-cols-[28px_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_150px] max-md:grid-cols-[28px_minmax(0,1fr)]"]} data-account-row={row.id}>
							<AgentLogo provider={row.provider} size={22} />
							<div class="min-w-0">
								<div class="truncate text-(length:--text-md)/(--lh) font-semibold text-fg">{row.title}</div>
								<div class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{row.subtitle}</div>
							</div>
							{#each [0, 1] as i (i)}
								{@const bar = row.bars[i]}
								<div class="flex min-w-0 flex-col gap-1 max-md:col-start-2" data-account-bar={bar?.kind}>
									{#if bar}
										<div class="flex justify-between gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="truncate">{bar.label}</span><span class="tabular-nums">{bar.text}</span></div>
										<div role="meter" aria-label="{row.title}, {bar.label}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bar.percent} class="h-1 overflow-hidden rounded-full bg-(--press)">
											<div class={["h-full", bar.warn ? "bg-warn" : "bg-fg"]} style="width:{Math.min(100, bar.percent)}%"></div>
										</div>
									{/if}
								</div>
							{/each}
							<div class="text-(length:--text-sm)/(--lh) text-(--text-2) max-md:col-start-2" data-account-note>
								{#if row.limited}
									<span class="inline-flex rounded-full bg-warn-bg px-2 py-0.5 font-medium text-warn-text">{row.note[0]}</span>
									{#if row.note[1]}<div>{row.note[1]}</div>{/if}
								{:else}
									{#each row.note as line, i (i)}<div>{line}</div>{/each}
								{/if}
							</div>
						</li>
					{/each}
				</ul>
				<p class="m-0 mt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">The bars are what each agent's CLI last reported during a turn. Accounts on an API key, and agents that do not report limits, show none.</p>
			{/if}

			{#if waiting.length}
				<h2 class="m-0 mb-3 mt-10 flex items-center gap-2 text-h3 font-normal">Waiting for a limit <span class="rounded-full bg-warn-bg px-2 text-(length:--text-sm)/(--lh) font-semibold text-warn-text" data-accounts-waiting-count>{waiting.length}</span></h2>
				<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-accounts-waiting>
					{#each waiting as row (row.chatId)}
						<li class={[ROW, "grid-cols-[auto_minmax(0,1fr)_auto] max-md:grid-cols-[auto_minmax(0,1fr)]"]} data-accounts-waiting-row={row.chatId}>
							<Icon name="clock" size={18} class="text-warn" />
							<div class="min-w-0">
								{#if row.href}
									<a href={row.href} class="text-(length:--text-md)/(--lh) font-semibold text-fg no-underline hover:underline">{row.title}</a>
								{:else}
									<div class="text-(length:--text-md)/(--lh) font-semibold text-fg">{row.title}</div>
								{/if}
								<div class="text-(length:--text-sm)/(--lh) text-(--text-2)">{row.detail}</div>
							</div>
							<div class="flex flex-wrap gap-2 max-md:col-start-2">
								{#each row.actions as action (action.id)}
									<Button variant={action.primary ? "primary" : "secondary"} size="sm" disabled={!!accounts.acting} loading={accounts.acting === `${row.chatId}:${action.id}`} onclick={() => void accounts.act(row, action)}><span data-accounts-action={action.kind}>{action.label}</span></Button>
								{/each}
							</div>
						</li>
					{/each}
				</ul>
			{/if}

			{#if tip}
				<div class="mt-6 rounded-card border-l-4 border-accent bg-accent-subtle px-4 py-3 text-(length:--text-md)/(--lh)" data-accounts-tip>
					<span class="font-semibold text-fg">{tip.title}</span> <span class="text-(--text-2)">{tip.text}</span>
				</div>
			{/if}
		</div>
	</div>
</div>

<AgentDialogs {agents} {runnersHref} onsignedin={accounts.signedIn} onsubmitkey={accounts.submitKey} {oncopy} />
