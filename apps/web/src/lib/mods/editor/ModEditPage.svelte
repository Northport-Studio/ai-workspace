<script lang="ts">
	/*
	 * The new shell's mod editor page body (plan O33), shared by `/[org]/[KEY]/mods/[mod]/edit` and
	 * `/[org]/mods/[mod]/edit`: `ModEditor` with the mod's chat (`ModChat` on the shared composer) as its left pane.
	 * Stateless: the route makes `ModEditRouteState` and hands it in.
	 */
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import ModEditor from "../ModEditor.svelte";
	import ModChat from "./ModChat.svelte";
	import type { ModEditSystems } from "./mod-edit-route.svelte.ts";

	interface Props {
		systems: ModEditSystems;
		modsHref: string;
		pageHref: string;
		canEdit: boolean;
		placeName: string;
		origin?: string | null;
		phone?: boolean;
		onask: (path: string) => void;
		ontest: () => void;
	}

	let { systems, modsHref, pageHref, canEdit, placeName, origin = null, phone = false, onask, ontest }: Props = $props();
	const chatState = $derived(systems.chat);
</script>

{#snippet chat()}
	<ModChat lines={chatState.lines} composer={composerProps(chatState.composer)} loading={chatState.loading} error={chatState.error} working={chatState.working} fresh={!chatState.containerId} onsend={() => void chatState.send()} />
{/snippet}

<ModEditor editor={systems.editor} workbench={systems.workbench} {modsHref} {pageHref} {canEdit} {placeName} {origin} {phone} {chat} {onask} {ontest} />
