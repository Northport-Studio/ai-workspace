<script lang="ts">
	import { PlaceRail, type RailPlace } from "@yard/shared/ui";

	let { current = "home", badges = true, runner = "connected" }: { current?: string; badges?: boolean; runner?: string } = $props();
	let note = $state("nothing yet");

	const places = $derived<RailPlace[]>([
		{ id: "home", label: "Home", icon: "home", href: "#home", badge: badges ? { kind: "warn", value: 3, label: "3 need you" } : null },
		{ id: "work", label: "Work", icon: "layers", href: "#work", badge: badges ? { kind: "count", value: 6, label: "6 working" } : null },
		{ id: "library", label: "Library", icon: "hash", href: "#library" },
		{ id: "chats", label: "Chats", icon: "chat", href: "#chats", badge: badges ? { kind: "count", value: 2, label: "2 unread" } : null },
		{ id: "files", label: "Files", icon: "folder", href: "#files" },
		{ id: "live", label: "Live", icon: "activity", href: "#live", badge: badges ? { kind: "mark", label: "1 failing" } : null },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: "#feedback", badge: badges ? { kind: "count", value: 4, label: "4 new" } : null },
	].map((place) => ({ ...place, current: place.id === current }) as RailPlace));
</script>

<div class="flex h-[640px] items-stretch border border-line" data-rail-note={note}>
	<PlaceRail
		{places}
		foot={[
			{ id: "repositories", label: "Repositories", icon: "repo" },
			{ id: "people", label: "People", icon: "users" },
			{ id: "settings", label: "Settings", icon: "gear" },
		]}
		runner={{ label: runner === "offline" ? "Runner offline" : "Runner connected", tone: runner === "offline" ? "danger" : "ok" }}
		onstartwork={() => (note = "start work")}
		startWorkKeys="Ctrl J"
		onplace={(place) => (note = place.id)}
		onfoot={(id) => (note = id)}
	/>
</div>
