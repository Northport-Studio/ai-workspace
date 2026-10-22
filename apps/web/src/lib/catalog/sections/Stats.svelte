<script lang="ts">
	/* Stats and Quick start: every component of the section has a story; this lists them, each with what it shows. */
	import SectionIndex from "../SectionIndex.svelte";
	import { covers } from "./stats.covers.ts";
</script>

<SectionIndex section="stats" names={covers} />
