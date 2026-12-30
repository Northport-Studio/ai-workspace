<!--
	The app page's Ports tab (A71): each port `app.yaml` names, its protocol, who may open it and its address. The
	first public http port answers at the app's own address; the others at `<subdomain>-<name>`; a tcp port or a
	private one is reached by sibling apps only. Same-origin forwards are listed under their port. Stateless.
-->
<script lang="ts">
	import type { AppConfigPort, HostedApp } from "@yard/shared/contract";
	import { EmptyState, Icon } from "@yard/shared/ui";
	import { portAddress } from "./app-page.svelte.ts";
	import { ACCESS_WORDS } from "./hosted.ts";

	interface Props {
		app: Pick<HostedApp, "url" | "subdomain" | "access">;
		ports: readonly AppConfigPort[];
		/** app.yaml could not be read (the runner is away) or does not parse. */
		unread?: string | null;
	}

	let { app, ports, unread = null }: Props = $props();

	const WHO = { team: "Team sign-in", public: "Anyone", link: "Anyone with the link" } as const;
	const firstPublic = $derived(ports.findIndex((p) => p.public && p.protocol !== "tcp"));
</script>

{#if unread}
	<EmptyState title="The ports could not be read" icon="plug">{unread}</EmptyState>
{:else if !ports.length}
	<EmptyState title="No ports" icon="plug">This app names no port in app.yaml, so it gets no address. Add one under <span class="p-mono">build.ports</span> in Config.</EmptyState>
{:else}
	<div class="p-card">
		<ul class="p-list lined" aria-label="Ports" data-app-ports>
			{#each ports as port, i (port.name)}
				{@const address = portAddress(app, port, i === firstPublic)}
				<li class="p-row tall" data-app-port={port.name}>
					<Icon name={port.public ? "globe" : "lock"} size="sm" />
					<span class="p-row-main">
						<span><span class="p-mono">{port.name}</span> <span class="p-c3">· {port.port}/{port.protocol}</span></span>
						{#if address}
							<a class="p-row-sub p-mono" href={address} target="_blank" rel="noreferrer">{address.replace(/^https?:\/\//, "")}</a>
						{:else}
							<span class="p-row-sub">{port.protocol === "tcp" ? "tcp: sibling apps only" : port.public ? "No hosting domain yet" : "Private: sibling apps only"}</span>
						{/if}
					</span>
					<span class="p-row-meta">{port.public ? (port.visibility ? WHO[port.visibility] : ACCESS_WORDS[app.access]) : "Private"}</span>
				</li>
				{#each port.forward as f (f.path)}
					<li class="p-row fwd">
						<Icon name="corner-down-right" size="sm" />
						<span class="p-row-title"><span class="p-mono">{f.path}</span> <span class="p-c3">to {f.app}</span></span>
					</li>
				{/each}
			{/each}
		</ul>
	</div>
{/if}

<style>
	.fwd {
		padding-left: 36px;
	}
	a.p-row-sub {
		text-decoration: none;
	}
	a.p-row-sub:hover {
		text-decoration: underline;
	}
</style>
