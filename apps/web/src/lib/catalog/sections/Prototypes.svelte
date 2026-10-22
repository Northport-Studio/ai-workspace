<script lang="ts">
	import { type CommentItem, PrototypeBlock, PrototypeForm, PrototypeHeader, PrototypeReview, PrototypeScreenCard, PrototypeScreenView, ScreenComments, type PrototypeCard, type PrototypeTile, type ReviewHistory, type ReviewScreen, type ScreenPin } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");
	let screenDraft = $state("");

	/** A stand-in for the picture of a mocked page: a top bar, a side list and a grid of tiles, with what the screen adds. */
	function shot(kind: "plain" | "selected" | "bar" | "dialog" | "folder" | "phone"): string {
		const tiles = [0, 1, 2, 3]
			.flatMap((col) => [0, 1, 2].map((row) => ({ col, row })))
			.map(({ col, row }) => {
				const picked = kind !== "plain" && kind !== "phone" && (col + row * 2) % 5 === 1;
				return `<rect x="${92 + col * 62}" y="${40 + row * 50}" width="52" height="40" rx="2" fill="gray" fill-opacity="${picked ? 0.42 : 0.16}" stroke="${picked ? "black" : "none"}" stroke-opacity="0.75"/>`;
			})
			.join("");
		const extra =
			kind === "bar"
				? `<rect x="150" y="174" width="130" height="14" rx="3" fill="black" fill-opacity="0.8"/>`
				: kind === "dialog"
					? `<rect width="360" height="225" fill="black" fill-opacity="0.28"/><rect x="110" y="62" width="150" height="84" rx="4" fill="white"/><rect x="122" y="76" width="84" height="8" rx="2" fill="black" fill-opacity="0.8"/><rect x="122" y="94" width="120" height="5" rx="2" fill="gray" fill-opacity="0.5"/><rect x="204" y="122" width="44" height="14" rx="3" fill="crimson"/><rect x="154" y="122" width="44" height="14" rx="3" fill="none" stroke="gray"/>`
					: kind === "folder"
						? `<rect x="150" y="150" width="130" height="14" rx="3" fill="black" fill-opacity="0.8"/><rect x="190" y="92" width="88" height="52" rx="3" fill="white" stroke="gray"/><rect x="198" y="102" width="60" height="5" rx="2" fill="gray" fill-opacity="0.6"/><rect x="198" y="114" width="52" height="5" rx="2" fill="gray" fill-opacity="0.6"/>`
						: "";
		const body =
			kind === "phone"
				? `<rect width="360" height="225" fill="gray" fill-opacity="0.06"/><rect x="146" y="14" width="68" height="196" rx="8" fill="white" stroke="gray" stroke-opacity="0.6"/><rect x="154" y="30" width="24" height="26" rx="2" fill="gray" fill-opacity="0.4" stroke="black"/><rect x="182" y="30" width="24" height="26" rx="2" fill="gray" fill-opacity="0.16"/><rect x="154" y="60" width="24" height="26" rx="2" fill="gray" fill-opacity="0.16"/><rect x="182" y="60" width="24" height="26" rx="2" fill="gray" fill-opacity="0.4" stroke="black"/><rect x="154" y="186" width="52" height="12" rx="3" fill="black" fill-opacity="0.8"/>`
				: `<rect width="360" height="225" fill="gray" fill-opacity="0.06"/><rect width="360" height="24" fill="gray" fill-opacity="0.14"/><rect x="10" y="9" width="46" height="6" rx="2" fill="gray" fill-opacity="0.6"/>${[0, 1, 2, 3].map((i) => `<rect x="12" y="${44 + i * 16}" width="${i === 1 ? 56 : 44}" height="6" rx="2" fill="gray" fill-opacity="${i === 1 ? 0.7 : 0.35}"/>`).join("")}${tiles}${extra}`;
		return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 360 225">${body}</svg>`)}`;
	}

	const TILES: PrototypeTile[] = [
		{ id: "selecting", name: "Selecting", src: shot("selected"), comments: 0 },
		{ id: "bulk-bar", name: "Bulk bar", src: shot("bar"), comments: 0 },
		{ id: "delete", name: "Delete", src: shot("dialog"), comments: 1, newest: 'Say how many assets, not "these items".' },
		{ id: "move", name: "Move to folder", src: shot("folder"), comments: 1, newest: "The folder list needs a search field." },
		{ id: "undo", name: "Undo", src: shot("bar"), comments: 0 },
		{ id: "phone", name: "On a phone", src: shot("phone"), comments: 1, newest: "Bar covers the last row?" },
	];
	const FIRST: PrototypeTile[] = [{ id: "today", name: "The page today", src: shot("plain"), comments: 0, capture: true }, ...TILES.slice(0, 2)];
	let picked = $state(new Set<string>(["delete"]));

	const SCREENS: ReviewScreen[] = TILES.map((tile) => ({ id: tile.id, name: tile.name, src: tile.src, page: `prototypes/bulk-select/round-2/${tile.id}.html`, pageHref: "#", comments: tile.comments, newest: tile.newest }));
	const OPEN: CommentItem[] = [{ id: "c1", author: "Alex", when: "today 10:12", text: 'Say how many assets, not "these items". Keep Cancel on the left.', state: "open", editable: true, removable: true, replies: [], attachments: [] }];
	const HISTORY: ReviewHistory[] = [{ round: 2, comments: [{ id: "c0", author: "Alex", when: "yesterday 16:40", text: "The button should say Delete, not Remove.", state: "used", replies: [], attachments: [] }] }];
	let screenId = $state("delete");
	let round = $state(2);
	let draft = $state("");
	let comments = $state(OPEN);
	let editing = $state<{ id: string; text: string } | null>(null);
	// The prototype's page: its head, its cards, its comments and one screen large.
	let pageRound = $state(24);
	let kept = $state<Record<string, boolean>>({ page: true, compose: true, stacks: false });
	let openComments = $state<string | null>("page");
	let pageDraft = $state("");
	let replyTo = $state<{ id: string; author: string } | null>(null);
	const CARDS = $derived<PrototypeCard[]>([
		{ id: "page", name: "A · Page", src: shot("selected"), badge: "Reworked", comments: 2, kept: kept.page ?? true },
		{ id: "compose", name: "B · Compose", src: shot("bar"), badge: "Carried over", comments: 0, kept: kept.compose ?? true },
		{ id: "stacks", name: "E · Stacks", src: shot("dialog"), badge: "New", comments: 0, kept: kept.stacks ?? true },
	]);
	const PAGE_COMMENTS: CommentItem[] = [
		{ id: "k1", pin: 1, author: "Henrik", when: "10 min ago", text: "Docs read better pinned at the top of the side nav.", state: "open", attachments: [], replies: [{ id: "k1r", author: "Agent", when: "9 min ago", text: "moving Docs to a pinned row when you refine.", agent: true, state: "open", attachments: [], replies: [] }] },
		{ id: "k2", pin: 2, author: "Alex", when: "6 min ago", text: "The doc header still has too much in it.", state: "sent", attachments: [], replies: [] },
	];
	const PINS: ScreenPin[] = [
		{ id: "k1", n: 1, x: 0.16, y: 0.3 },
		{ id: "k2", n: 2, x: 0.5, y: 0.08 },
	];
	let pinOpen = $state<string | null>("k1");
	const reviewed = $derived(round === 2 ? SCREENS : SCREENS.slice(0, 5).map((screen) => ({ ...screen, page: screen.page.replace("round-2", "round-1"), comments: 0, newest: undefined })));
</script>







