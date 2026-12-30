<script lang="ts">
	import { onMount } from "svelte";
	import { Button, ChartLegend, ColumnChart, DeltaBadge, EmptyState, Segmented, SettingsHeading, SettingRow, Skeleton, StatTile, Status, Tag, TextField } from "@yard/shared/ui";
	import { admin, type AdminUser } from "#lib/admin/admin.svelte.ts";
	import InsightCard from "#lib/admin/InsightCard.svelte";
	import PeriodBar from "#lib/admin/PeriodBar.svelte";
	import { beforeName, n, pct, periodName, rangeText, ratio, weekLabel } from "#lib/admin/insights.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	onMount(() => {
		void admin.loadPeople();
		void admin.loadUsers();
	});
	const g = $derived(admin.people);
	const FUNNEL = [
		{ key: "signedUp", label: "Signed up" },
		{ key: "inWorkspace", label: "In a workspace" },
		{ key: "ranAgent", label: "Ran a first agent" },
		{ key: "cameBack", label: "Came back in week 2" },
	] as const;
	/** A cohort cell: the share of the week's joiners who ran an agent that week, shaded by it. */
	const shade = (share: number) => `background: color-mix(in srgb, var(--accent) ${Math.round(20 + share * 70)}%, var(--surface))`;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const search = (value: string) => {
		admin.query = value;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void admin.loadUsers(), 250);
	};

	const isOwner = $derived(admin.claim?.isOwner ?? false);
	/** Other admins are the owner's to manage. */
	const canManage = (u: AdminUser) => isOwner || !u.isAdmin || u.id === auth.user?.id;


	async function toggle(u: AdminUser, body: { isAdmin?: boolean; disabled?: boolean; approved?: true }, done: string) {
		if (await admin.updateUser(u.id, body)) toasts.show(done);
		else toasts.show(admin.error ?? "Could not change that", "error");
	}
</script>

<SettingsHeading first title="People" description="Who joins, who sticks, and everyone with an account." />
<PeriodBar days={admin.days} compare={admin.compare} range={g ? rangeText(g.range) : undefined} onchange={(d, c) => admin.setPeriod(d, c, admin.loadPeople)} />
{#if !g}
	<Skeleton width={240} />
{:else}
	{@const w1 = g.ranAgentWeek1}
	<div class="grid grid-cols-4 gap-2 max-md:grid-cols-2" data-admin-growth>
		<StatTile label="New accounts" value={n(g.newAccounts.current)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={g.newAccounts.current} previous={g.newAccounts.previous} /><span>was {n(g.newAccounts.previous)}</span></span>
		</StatTile>
		<StatTile label="Weekly active" value={n(g.weeklyActive.current)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><DeltaBadge current={g.weeklyActive.current} previous={g.weeklyActive.previous} /><span>{pct(ratio(g.weeklyActive.current, g.people))} of everyone</span></span>
		</StatTile>
		<StatTile label="Ran an agent in week 1" value={w1.current === null ? "None" : pct(w1.current)}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
				{#if w1.current !== null && w1.previous !== null}<DeltaBadge kind="points" current={w1.current} previous={w1.previous} />{/if}
				<span>{w1.current === null ? "Nobody joined in this period" : w1.previous === null ? "nobody joined before" : `was ${pct(w1.previous)}`}</span>
			</span>
		</StatTile>
		<StatTile label="Waiting for access" value={n(g.waiting)}>
			{#if g.waiting}<button type="button" class="cursor-pointer self-start border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text hover:underline" onclick={() => admin.showUsers("waiting")}>Review</button>{:else}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Nobody waiting</span>{/if}
		</StatTile>
	</div>
	<div class="grid grid-cols-2 gap-3 max-md:grid-cols-1">
		<InsightCard title="New accounts per week">
			{#snippet aside()}<ChartLegend items={[{ label: "Last 12 weeks", tone: "darkest" }, { label: "12 weeks before", tone: "light" }]} />{/snippet}
			<ColumnChart
				mode="grouped"
				label="New accounts per week, the last 12 weeks against the 12 before"
				labels={g.signupsPerWeek.weeks.map((w) => `Week of ${weekLabel(w)}`)}
				axis={g.signupsPerWeek.weeks.map(weekLabel)}
				height={180}
				series={[
					{ name: "12 weeks before", values: g.signupsPerWeek.previous, tone: "light" },
					{ name: "Last 12 weeks", values: g.signupsPerWeek.current, tone: "darkest" },
				]}
			/>
		</InsightCard>
		<InsightCard title="Sign-up to second week">
			{#snippet aside()}<ChartLegend items={[{ label: periodName(admin.days), tone: "darkest" }, { label: beforeName(admin.days, admin.compare), tone: "light" }]} />{/snippet}
			<ul class="m-0 flex list-none flex-col gap-3 p-0" data-admin-funnel>
				{#each FUNNEL as step (step.key)}
					{@const now = ratio(g.funnel.current[step.key], g.funnel.current.signedUp)}
					{@const was = ratio(g.funnel.previous[step.key], g.funnel.previous.signedUp)}
					<li class="flex flex-col gap-1">
						<span class="flex items-center gap-3 text-(length:--text-sm)/(--lh)">
							<span class="min-w-0 flex-1 text-fg">{step.label}</span>
							<span class="font-medium tabular-nums text-fg">{n(g.funnel.current[step.key])}</span>
							<span class="w-12 text-right tabular-nums text-(--text-2)">{pct(now)}</span>
							<span class="w-20 text-right tabular-nums text-(--text-2)">was {pct(was)}</span>
						</span>
						<span class="flex h-2 w-full overflow-hidden rounded-(--r-2) bg-(--hover)" aria-hidden="true"><span class="h-full bg-(--text)" style="width:{now * 100}%"></span></span>
						<span class="flex h-1.5 w-full overflow-hidden rounded-(--r-2)" aria-hidden="true"><span class="h-full bg-(--line-strong)" style="width:{was * 100}%"></span></span>
					</li>
				{/each}
			</ul>
			<p class="m-0 pb-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Of the people who joined in each period. Someone who joined less than two weeks ago can still come back.</p>
		</InsightCard>
	</div>
	<InsightCard title="Who is still active, by the week they joined">
		{#snippet aside()}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Ran an agent in that week</span>{/snippet}
		<div class="overflow-x-auto">
			<table class="w-full border-collapse text-(length:--text-sm)/(--lh)" data-admin-cohorts>
				<thead class="text-left text-(--text-2)">
					<tr>
						<th class="h-10 px-3 py-2 font-medium">Joined</th>
						<th class="h-10 px-3 py-2 text-right font-medium">People</th>
						{#each Array.from({ length: 7 }, (_, i) => i) as i (i)}<th class="h-10 px-1 py-2 text-center font-medium">{i === 0 ? "Week 1" : i + 1}</th>{/each}
					</tr>
				</thead>
				<tbody>
					{#each g.cohorts as row, ri (row.week)}
						<tr class="border-t border-line text-fg">
							<td class="h-11 whitespace-nowrap px-3 py-1">{ri === 0 ? "Week of " : ""}{weekLabel(row.week)}</td>
							<td class="h-11 px-3 py-1 text-right tabular-nums">{n(row.people)}</td>
							{#each Array.from({ length: 7 }, (_, i) => i) as i (i)}
								{@const active = row.active[i]}
								<td class="h-11 px-0.5 py-1">
									{#if active !== undefined && row.people > 0}
										<span class="flex h-9 items-center justify-center rounded-(--r-2) tabular-nums text-accent-contrast" style={shade(ratio(active, row.people))} title="{active} of {row.people}">{pct(ratio(active, row.people))}</span>
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</InsightCard>
{/if}

<SettingsHeading title="Everyone" description="Everyone with an account. Only the owner makes and removes admins. Disabling someone signs them out and stops them signing in. Waiting: new accounts that asked for early access, until you let them in." />
<div class="flex flex-wrap items-end gap-[10px]">
	<Segmented
		items={[
			{ value: "all", label: "Everyone" },
			{ value: "waiting", label: "Waiting" },
		]}
		value={admin.usersView}
		onchange={(v) => admin.showUsers(v as "all" | "waiting")}
		label="Show"
	/>
	<div class="min-w-[200px] flex-1"><TextField size="sm" label="Search" placeholder="Search by name or email" value={admin.query} oninput={search} /></div>
</div>
{#if !admin.users}
	<Skeleton width={240} />
{:else if admin.users.length === 0}
	{#if admin.usersView === "waiting" && !admin.query.trim()}
		<EmptyState title="Nobody is waiting">New accounts show up here while early access is on (System).</EmptyState>
	{:else}
		<EmptyState title="Nobody matches">Try part of an email address.</EmptyState>
	{/if}
{:else}
	<div class="flex flex-col gap-[6px]" data-admin-users>
		{#each admin.users as u (u.id)}
			<div data-admin-user={u.email}>
				<SettingRow variant="list" label={u.name} description="{u.email}, {u.orgs} {u.orgs === 1 ? 'organization' : 'organizations'}, {u.sessions} signed-in {u.sessions === 1 ? 'device' : 'devices'}, joined {relativeTime(u.createdAt)}" busy={admin.busy?.endsWith(u.id) ?? false}>
					{#snippet lead()}
						{#if u.isOwner}<Tag>Owner</Tag>{:else if u.isAdmin}<Tag>Admin</Tag>{/if}
						{#if u.disabled}<Status label="Disabled" tone="danger" />{/if}
						{#if !u.approved}<Status label="Waiting" tone="warn" />{/if}
					{/snippet}
					{#snippet actions()}
						{#if !u.approved && !u.disabled}
							<Button variant="primary" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { approved: true }, `${u.name} is in: we emailed them`)}>Approve</Button>
						{/if}
						{#if isOwner && !u.isOwner}
							<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={() => toggle(u, { isAdmin: !u.isAdmin }, u.isAdmin ? `${u.name} is no longer an admin` : `${u.name} is an admin`)}>{u.isAdmin ? "Remove admin" : "Make admin"}</Button>
						{/if}
						{#if u.sessions > 0 && canManage(u)}
							<Button variant="ghost" size="sm" disabled={admin.busy !== null} onclick={async () => (await admin.signOut(u.id)) && toasts.show(`${u.name} was signed out everywhere`)}>Sign out</Button>
						{/if}
						{#if !u.isOwner && u.id !== auth.user?.id && canManage(u)}
							<Button variant="ghost" size="sm" class={u.disabled ? "" : "text-danger-text"} disabled={admin.busy !== null} onclick={() => toggle(u, { disabled: !u.disabled }, u.disabled ? `${u.name} can sign in again` : `${u.name} is disabled`)}>{u.disabled ? "Enable" : "Disable"}</Button>
						{/if}
					{/snippet}
				</SettingRow>
			</div>
		{/each}
	</div>
{/if}
