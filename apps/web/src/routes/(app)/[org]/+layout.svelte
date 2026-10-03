<script lang="ts">
	import { untrack } from "svelte";
	import { MediaQuery } from "svelte/reactivity";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import FeedbackButton from "#lib/feedback/FeedbackButton.svelte";
	import { Avatar, Banner, Button, Logo, Menu, MenuDivider, MenuItem, NavRow, OrgSwitcher, Spinner, UserBadge } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY, ROLE_LABEL } from "#lib/state/nav.ts";
	import { OrgState, setOrgState } from "#lib/state/orgs.svelte.ts";
	import { RunnersState } from "#lib/state/runners.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";

	let { children } = $props();

	const org = setOrgState(new OrgState());
	const slug = $derived(page.params.org ?? "");

	// Below 768px the sidebar becomes a top bar. Only one of the two is rendered.
	const narrow = new MediaQuery("max-width: 767px");

	let switcherOpen = $state(false);
	let userMenuOpen = $state(false);
	let userAnchor = $state<HTMLElement | null>(null);

	$effect(() => {
		const wanted = slug;
		// A rename changes the slug of the org that is already loaded: nothing to fetch then.
		untrack(() => {
			if (org.org?.slug !== wanted) org.load(wanted);
		});
	});

	$effect(() => {
		if (org.org) localStorage.setItem(LAST_ORG_KEY, org.org.slug);
	});

	const base = $derived(`/${slug}`);
	const path = $derived(page.url.pathname.replace(/\/$/, ""));
	// A workspace is a full-window surface: while one is open the organization chrome is not rendered,
	// so nothing behind the workspace frame can be focused or is read out.
	const inWorkspace = $derived(path.startsWith(`${base}/w/`));

	// The counters next to Workspaces and Runners. Refreshed whenever an organization page is shown.
	const workspaces = new WorkspacesState(() => org.org?.id);
	const runners = new RunnersState(() => org.org?.id);
	$effect(() => {
		void path;
		if (!org.org?.id || inWorkspace) return;
		untrack(() => {
			void workspaces.load();
			void runners.load();
		});
	});

	const nav = $derived([
		{ label: "Workspaces", href: base, active: path === base, count: workspaces.loaded && !workspaces.error ? workspaces.workspaces.length : undefined },
		{ label: "Runners", href: `${base}/runners`, active: path.startsWith(`${base}/runners`), count: runners.loaded && !runners.error ? runners.runners.length : undefined },
		{ label: "Hosters", href: `${base}/hosters`, active: path.startsWith(`${base}/hosters`), count: undefined },
		{ label: "Settings", href: `${base}/settings`, active: path.startsWith(`${base}/settings`), count: undefined },
	]);

	const orgOptions = $derived(auth.orgs.map((o) => ({ id: o.id, name: o.id === org.org?.id ? org.org.name : o.name })));
	const currentId = $derived(org.org?.id ?? auth.orgs.find((o) => o.slug === slug)?.id ?? "");
	const roleLabel = $derived(org.org ? ROLE_LABEL[org.org.role] : "");

	function selectOrg(id: string) {
		switcherOpen = false;
		const target = auth.orgs.find((o) => o.id === id);
		if (target && target.slug !== slug) goto(`/${target.slug}`);
	}

	function newOrg() {
		switcherOpen = false;
		goto("/setup");
	}

	async function signOut() {
		if (await auth.signOut()) await goto("/signin");
	}
</script>

{#snippet switcher()}
	<OrgSwitcher orgs={orgOptions} {currentId} open={switcherOpen} ontoggle={() => (switcherOpen = !switcherOpen)} onselect={selectOrg} oncreate={newOrg} />
{/snippet}

{#snippet userMenu(placement: "top-start" | "bottom-end")}
	{#if userMenuOpen}
		<Menu anchor={userAnchor} {placement} width={200} label="Account" onclose={() => (userMenuOpen = false)}>
			<MenuItem onselect={() => goto("/account")}>Account</MenuItem>
			<MenuDivider />
			<MenuItem onselect={signOut}>Sign out</MenuItem>
		</Menu>
	{/if}
{/snippet}

{#if org.notFound}
	<div class="grid min-h-screen place-items-center bg-bg p-[24px] text-fg" data-page="org-not-found">
		<div class="flex max-w-[380px] flex-col items-center gap-[14px] text-center">
			<Logo href="/" />
			<h1 class="m-0 mt-[10px] text-[28px] font-semibold tracking-[-.02em]">Organization not found</h1>
			<p class="m-0 text-[14px] leading-[1.5] text-fg-3">
				There is no organization at <span class="break-all font-mono text-[13px] text-fg-2">useyard.app/{slug}</span>, or you are not a member of it.
			</p>
			<Button variant="outline" href="/app">Go to your organizations</Button>
		</div>
	</div>
{:else}
	<div class="flex min-h-screen flex-col bg-bg text-fg md:h-screen md:flex-row md:overflow-hidden">
		{#if inWorkspace}
			<!-- The workspace frame covers the window. -->
		{:else if narrow.current}
			<header class="sticky top-0 z-20 flex flex-none flex-col gap-[6px] border-b border-line-faint bg-bg-deep px-[10px] pb-[8px] pt-[8px]">
				<div class="flex items-center gap-[8px]">
					<Logo href={base} markOnly size={20} label="Yard home" />
					<div class="min-w-0 max-w-[240px] flex-1">{@render switcher()}</div>
					<div class="flex-1"></div>
					<FeedbackButton where={{ orgId: org.org?.id }} />
					{#if auth.user}
						<button
							bind:this={userAnchor}
							type="button"
							aria-label="Account menu"
							aria-haspopup="menu"
							aria-expanded={userMenuOpen}
							class={["flex-none rounded-full border-none p-[4px] transition-colors duration-100", userMenuOpen ? "bg-hover" : "bg-transparent hover:bg-white/4"]}
							onclick={() => (userMenuOpen = !userMenuOpen)}
						>
							<Avatar name={auth.user.name} seed={auth.user.id} size={26} />
						</button>
						{@render userMenu("bottom-end")}
					{/if}
				</div>
				<nav aria-label="Organization" class="-mx-[10px] flex gap-[4px] overflow-x-auto px-[10px]">
					{#each nav as item (item.href)}
						<div class="flex-none"><NavRow label={item.label} href={item.href} active={item.active} count={item.count} /></div>
					{/each}
				</nav>
			</header>
		{:else}
			<aside class="flex w-[240px] flex-none flex-col gap-[4px] border-r border-line-faint bg-bg-deep px-[10px] py-[14px]">
				<div class="flex items-center gap-[6px] pl-[6px]">
					<Logo href={base} markOnly size={20} label="Yard home" />
					<div class="min-w-0 flex-1">{@render switcher()}</div>
				</div>
				<div class="h-[10px] flex-none"></div>
				<nav aria-label="Organization" class="flex flex-col gap-[4px]">
					{#each nav as item (item.href)}
						<NavRow label={item.label} href={item.href} active={item.active} count={item.count} />
					{/each}
				</nav>
				<div class="flex-1"></div>
				<FeedbackButton variant="row" where={{ orgId: org.org?.id }} />
				{#if auth.user}
					<div bind:this={userAnchor}>
						<UserBadge name={auth.user.name} role={roleLabel} seed={auth.user.id} onclick={() => (userMenuOpen = !userMenuOpen)} />
					</div>
					{@render userMenu("top-start")}
				{/if}
			</aside>
		{/if}

		<main class="min-w-0 flex-1 md:overflow-auto">
			<div class="mx-auto box-content flex max-w-[1100px] flex-col gap-[22px] px-[16px] pb-[60px] pt-[24px] md:px-[32px] md:pt-[36px]">
				{#if org.org}
					{@render children()}
				{:else if org.error}
					<Banner tone="red">
						{org.error}
						{#snippet action()}<Button variant="outline" size="xs" onclick={() => org.load(slug)}>Try again</Button>{/snippet}
					</Banner>
				{:else}
					<div class="flex justify-center py-[80px]"><Spinner size={18} /></div>
				{/if}
			</div>
		</main>
	</div>
{/if}
