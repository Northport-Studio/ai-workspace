<script lang="ts">
	import { legalDoc } from "#lib/marketing/legal-docs.ts";
	import LegalArticle from "#lib/marketing/LegalArticle.svelte";
</script>

<LegalArticle doc={legalDoc("privacy")!} path="/privacy" />
