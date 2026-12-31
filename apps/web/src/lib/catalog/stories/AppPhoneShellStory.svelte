<script lang="ts">
	/*
	 * The new shell on a phone (F46) in a 390-wide frame: Home or an app's inner page (Back in the top bar), the More
	 * sheet with a mod's row, and Inspect on (F47) outlining the parts mods fill. Made-up places, no server.
	 */
	import { untrack } from "svelte";
	import InspectLayer from "#lib/inspect/InspectLayer.svelte";
	import { Inspect } from "#lib/inspect/inspect.svelte.ts";
	import PhoneShell from "#lib/shell/phone/PhoneShell.svelte";
	import { PhoneChrome, type MoreRow, type PhoneTabLink } from "#lib/shell/phone/phone.svelte.ts";

	let p: { page?: string; more?: boolean; inspect?: boolean; hidden?: boolean; install?: string; tall?: boolean } = $props();

	const chrome = new PhoneChrome();
	const inspect = new Inspect(() => null);
	// ui-state: the More sheet and the sidebar drawer, opened from the frame; an arg change starts them over.
	let moreOpen = $state(false);
	let sidebarOpen = $state(false);
	$effect(() => {
		moreOpen = !!p.more;
		untrack(() => (sidebarOpen = false));
	});
	$effect(() => {
		chrome.scrolledAway = !!p.hidden;
	});
	// Add to home screen (O54) as Chromium (Install) or Safari on an iPhone (the steps) offers it.
	$effect(() => {
		const kind = p.install === "prompt" || p.install === "ios" ? p.install : null;
		untrack(() => chrome.install.preview(kind));
	});
	$effect(() => {
		if (p.inspect) untrack(() => inspect.open());
		else untrack(() => inspect.close());
		return () => inspect.close();
	});

	const TABS: PhoneTabLink[] = [
		{ id: "home", label: "Home", icon: "house", href: "#home" },
		{ id: "inbox", label: "Inbox", icon: "inbox", href: "#inbox", count: 3 },
		{ id: "items", label: "Items", icon: "circle-dot", href: "#items" },
		{ id: "chat", label: "Chat", icon: "message-circle", href: "#chat" },
	];
	const MORE: MoreRow[] = [
		{ key: "docs", label: "Docs", icon: "file-text", href: "#docs" },
		{ key: "files", label: "Files", icon: "folder", href: "#files" },
		{ key: "runs", label: "Runs", icon: "play", href: "#runs" },
		{ key: "mod:standup", label: "Standup", icon: "users", href: "#standup", count: 2, mod: "standup" },
	];
	const ITEMS = ["Fix the shed door hinge", "Order cedar boards", "Paint the trim", "Seal the roof", "Hang the tool rack", "Lay the gravel path", "Fit the window", "Oil the hinges", "Sweep the floor", "Stack the logs", "Clear the gutter", "Mount the shelf", "Check the lock", "Store the mower"];
	const inner = $derived(p.page === "item");

	// ui-state: the frame, and where it sits in the window: Inspect draws in window coordinates, and the catalog's
	// preview box is a containing block for fixed parts, so the layer is moved back to the window's corner.
	let frame = $state<HTMLElement>();
	let at = $state({ x: 0, y: 0 });
	$effect(() => {
		if (!p.inspect || !frame) return;
		const r = frame.getBoundingClientRect();
		at = { x: r.left, y: r.top };
	});
</script>

<div class={["frame", { tall: p.tall }]} bind:this={frame}>
	<PhoneShell
		title={inner || p.page === "items" ? "Items" : "Home"}
		sub="Garden shed"
		back={inner ? "#items" : null}
		pageTitle={inner ? "SHED-41" : undefined}
		ask={{ label: "Ask", icon: "message-circle-question", run: () => {} }}
		onmenu={() => {}}
		tabs={TABS}
		current={inner || p.page === "items" ? "items" : "home"}
		more={MORE}
		{chrome}
		{moreOpen}
		onmore={(open) => (moreOpen = open)}
		{sidebarOpen}
		onsidebar={(open) => ((sidebarOpen = open), (moreOpen = false))}
		onsearch={() => {}}
		fab={{ label: "Ask", icon: "message-circle-question", run: () => {} }}
		contained
	>
		{#snippet sidebar()}
			<nav class="side"><a class="p-mi" href="#shed">Garden shed</a><a class="p-mi" href="#moon">Moon base</a></nav>
		{/snippet}
		<!-- As the shell's pane area: the page scrolls in the pane's body, not in the phone's. -->
		<div data-pane-body class="scroller">
		{#if inner}
			<article class="page">
				<h2 class="title">Fix the shed door hinge</h2>
				<p class="muted">The top hinge has pulled out of the frame. Replace the screws with longer ones.</p>
				<div class="p-card widget" data-slot="item.panel" data-mod="checklist">Checklist · 2 of 5</div>
			</article>
		{:else if p.page === "items"}
			<ul class="list">
				{#each ITEMS as title, i (title)}<li class="p-row"><span class="key">SHED-{40 + i}</span>{title}</li>{/each}
			</ul>
		{:else}
			<div class="page">
				<div class="p-card widget" data-slot="home.widget" data-mod="running">Running · 2 agents</div>
				<div class="p-card widget" data-slot="home.widget" data-mod="standup">Standup · today</div>
				<ul class="list">
					{#each ITEMS as title, i (title)}<li class="p-row"><span class="key">SHED-{40 + i}</span>{title}</li>{/each}
				</ul>
			</div>
		{/if}
		</div>
	</PhoneShell>
	{#if p.inspect}
		<div class="window" style="transform: translate({-at.x}px, {-at.y}px)">
			<InspectLayer {inspect} views={[{ mod: "running", view: { title: "Running", slots: ["home.widget"] } }, { mod: "standup", view: { title: "Standup", slots: ["home.widget", "phone.more"] } }]} register={() => () => {}} registry={{ provide: () => () => {} }} />
		</div>
	{/if}
</div>

<style>
	.frame {
		position: relative;
		width: 390px;
		height: 640px;
		overflow: hidden;
		border-radius: var(--r-3);
		box-shadow: var(--shadow-2);
	}
	.frame.tall {
		height: 844px;
	}
	.window {
		position: absolute;
		left: 0;
		top: 0;
		width: 100vw;
		height: 100vh;
		pointer-events: none;
	}
	.window > :global(*) {
		pointer-events: auto;
	}
	.page {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s3);
	}
	.widget {
		padding: var(--s4);
	}
	.scroller {
		height: 100%;
		overflow: auto;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list .p-row {
		min-height: 44px;
		gap: var(--s2);
	}
	.key {
		color: var(--text-3);
		font-family: var(--font-mono);
	}
	.title {
		margin: 0;
		font-size: var(--text-lg);
	}
	.muted {
		color: var(--text-3);
		margin: 0;
	}
	.side {
		display: flex;
		flex-direction: column;
		padding: var(--s3);
	}
</style>
