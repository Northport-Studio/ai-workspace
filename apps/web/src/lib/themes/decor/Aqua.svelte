<script lang="ts">
	import type { ThemeActions } from "../registry.ts";
	/** The Dock: Finder opens the workspace home; the others are pictures. */
	let { actions }: { actions: ThemeActions } = $props();
</script>

<div class="decor-dock">
	<button type="button" class="decor-dock-item" aria-label="Home" data-decor-action="finder" onclick={actions.home}>🗂️</button>
	<span class="decor-dock-item">🧭</span><span class="decor-dock-item">✉️</span><span class="decor-dock-item run">🧱</span><span class="decor-dock-item">🎵</span><span class="decor-dock-item">⚙️</span>
	<span class="decor-dock-sep"></span>
	<span class="decor-dock-item">🗑️</span>
</div>
