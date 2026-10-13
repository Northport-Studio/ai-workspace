<script lang="ts">
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import AppearanceFields from "./AppearanceFields.svelte";
</script>

<div class="contents" data-account-section="appearance">
	<p class="m-0 text-body text-fg-muted">How Yard looks in this browser. These choices are kept on this device only, not on your account.</p>

	<AppearanceFields settings theme={appearance.theme} textSize={appearance.textSize} ontheme={(theme) => appearance.setTheme(theme)} font={appearance.font} ontextsize={(size) => appearance.setTextSize(size)} onfont={(font) => appearance.setFont(font)} projectRows={appearance.projectRows} onprojectrows={(rows) => appearance.setProjectRows(rows)} />
</div>
