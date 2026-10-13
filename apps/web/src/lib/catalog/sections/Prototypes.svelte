<script lang="ts">
	import { PrototypeBlock, PrototypeForm, PrototypeHeader, PrototypeReview, PrototypeScreenCard, PrototypeScreenView, ScreenComments, type PrototypeCard, type PrototypeTile, type ReviewComment, type ReviewHistory, type ReviewScreen, type ScreenCommentItem, type ScreenPin } from "@yard/shared/ui";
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
	const OPEN: ReviewComment[] = [{ id: "c1", author: "Alex", when: "today 10:12", text: 'Say how many assets, not "these items". Keep Cancel on the left.', mine: true }];
	const HISTORY: ReviewHistory[] = [{ round: 2, comments: [{ id: "c0", author: "Alex", when: "yesterday 16:40", text: "The button should say Delete, not Remove." }] }];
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
	const PAGE_COMMENTS: ScreenCommentItem[] = [
		{ id: "k1", n: 1, author: "Henrik", age: "10 min ago", text: "Docs read better pinned at the top of the side nav.", replies: [{ id: "k1r", author: "Agent", age: "9 min ago", text: "moving Docs to a pinned row when you refine.", agent: true }] },
		{ id: "k2", n: 2, author: "Alex", age: "6 min ago", text: "The doc header still has too much in it.", sent: true, replies: [] },
	];
	const PINS: ScreenPin[] = [
		{ id: "k1", n: 1, x: 0.16, y: 0.3 },
		{ id: "k2", n: 2, x: 0.5, y: 0.08 },
	];
	let pinOpen = $state<string | null>("k1");
	const reviewed = $derived(round === 2 ? SCREENS : SCREENS.slice(0, 5).map((screen) => ({ ...screen, page: screen.page.replace("round-2", "round-1"), comments: 0, newest: undefined })));
</script>

<Demo name="PrototypeBlock" note="a prototype on a board: the gallery with open comments and Refine as its one primary button; without an open comment the primary is Create spec; a screen picked as chat context; the first round being made; a refine being made (the round stays); the agent asked a question (before the first round, and before the next), with Answer as the primary button; nothing yet; an error; loading; read-only · {note}">
	{#snippet children(theme)}
		<div class="grid w-full gap-4">
			<div class="w-[520px] max-w-full" data-demo="gallery">
				<PrototypeBlock
					title="Bulk select in the asset library"
					round={2}
					screens={TILES}
					folder="prototypes/bulk-select/round-2"
					comments={3}
					refine={3}
					selected={picked}
					canEdit
					onopen={(id) => (note = id ? `review ${id}` : "open the review")}
					onselect={(id) => {
						if (theme !== "light") return;
						const next = new Set(picked);
						if (!next.delete(id)) next.add(id);
						picked = next;
					}}
					onrefine={() => (note = "refine")}
					onspec={() => (note = "create spec")}
					onstart={() => (note = "start work")}
					onlog={() => (note = "open its log")}
					onfolder={() => (note = "open the folder")}
				/>
			</div>
			<div class="w-[520px] max-w-full" data-demo="no-comments">
				<PrototypeBlock title="Bulk select in the asset library" round={1} screens={FIRST} folder="prototypes/bulk-select/round-1" canEdit onopen={() => {}} onselect={() => {}} onrefine={() => {}} onspec={() => (note = "create spec")} onstart={() => (note = "start work")} onlog={() => {}} onfolder={() => {}} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="working">
				<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} working={{ caption: "Reading src/routes/folders/+page.svelte" }} request="A share dialog for folders: pick people, read-only or edit, and a link that expires." canEdit onlog={() => (note = "open its log")} onstop={() => (note = "stop")} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="refining">
				<PrototypeBlock title="Bulk select in the asset library" round={2} screens={TILES} folder="prototypes/bulk-select/round-2" comments={3} working={{ caption: null }} canEdit onopen={() => {}} onlog={() => {}} onstop={() => {}} onrefine={() => {}} onspec={() => {}} onstart={() => {}} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="asking">
				<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} asking={{ questions: ["Which page should the share dialog open from: the folder list or the folder itself?"] }} request="A share dialog for folders: pick people, read-only or edit, and a link that expires." canEdit onlog={() => (note = "open its log")} onanswer={() => (note = "answer")} onretry={() => {}} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="asking-round">
				<PrototypeBlock title="Bulk select in the asset library" round={1} screens={FIRST} folder="prototypes/bulk-select/round-1" comments={1} asking={{ questions: ["Should Delete ask for confirmation, or offer Undo afterwards?", "Is the bar also shown on a phone?"] }} canEdit onopen={() => {}} onlog={() => {}} onanswer={() => (note = "answer")} onrefine={() => {}} onspec={() => {}} onstart={() => {}} onfolder={() => {}} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="empty">
				<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} request="A share dialog for folders." canEdit onlog={() => {}} onretry={() => (note = "ask again")} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="error">
				<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} request="A share dialog for folders." error="The agent stopped with an error. Open its log to see why." canEdit onlog={() => {}} onretry={() => (note = "ask again")} />
			</div>
			<div class="w-[520px] max-w-full" data-demo="loading"><PrototypeBlock title="Bulk select in the asset library" round={2} screens={[]} loading /></div>
			<div class="w-[520px] max-w-full" data-demo="viewer">
				<PrototypeBlock title="Bulk select in the asset library" round={2} screens={TILES.slice(0, 3)} folder="prototypes/bulk-select/round-2" comments={1} refine={1} onopen={() => {}} />
			</div>
		</div>
	{/snippet}
</Demo>

<Demo name="PrototypeReview" note="the opened prototype: the screens with their open comments, the open screen large with its page (the picture opens fitted on its shorter side and centred, so a tall screen fills the width and a wide one the height; the wheel or a drag moves along the rest, and it zooms with its buttons, a pinch, Ctrl or ⌘ and the wheel or a double click), its comments (the author edits or deletes their own), the field, and under them the comments a round was made from; the round switch shows an earlier round read-only; one column on a phone; a round being made; the agent's question with Answer" column>
	{#snippet children(theme)}
		<div class="h-[640px] w-full overflow-hidden rounded-panel border border-line" data-demo="review">
			<PrototypeReview
				title="Bulk select in the asset library"
				rounds={[1, 2]}
				{round}
				current={2}
				screens={reviewed}
				{screenId}
				comments={round === 2 && screenId === "delete" ? comments : []}
				history={screenId === "delete" ? (round === 2 ? HISTORY : []) : []}
				total={3}
				refine={3}
				canEdit
				{draft}
				{editing}
				onround={(next) => theme === "light" && (round = next)}
				onscreen={(id) => theme === "light" && (screenId = id)}
				ondraft={(text) => (draft = text)}
				oncomment={() => {
					comments = [...comments, { id: `c${comments.length + 2}`, author: "Alex", when: "just now", text: draft, mine: true }];
					draft = "";
				}}
				onedit={(id) => (editing = { id, text: comments.find((c) => c.id === id)?.text ?? "" })}
				oneditdraft={(text) => editing && (editing = { ...editing, text })}
				onsave={() => {
					comments = comments.map((c) => (c.id === editing?.id ? { ...c, text: editing.text } : c));
					editing = null;
				}}
				oncanceledit={() => (editing = null)}
				ondelete={(id) => (comments = comments.filter((c) => c.id !== id))}
				onfiles={() => (note = "open the folder")}
				onrefine={() => (note = "refine")}
				onspec={() => (note = "create spec")}
				onstart={() => (note = "start work")}
				onlog={() => (note = "open its log")}
				onclose={() => (note = "close")}
			/>
		</div>
		<div class="grid w-full gap-4">
			<div class="h-[720px] w-[390px] max-w-full overflow-hidden rounded-panel border border-line" data-demo="review-narrow">
				<PrototypeReview variant="narrow" title="Bulk select in the asset library" rounds={[1, 2]} round={2} current={2} screens={SCREENS.slice(2)} screenId="delete" comments={OPEN} history={HISTORY} total={3} refine={3} canEdit draft="" onround={() => {}} onscreen={() => {}} ondraft={() => {}} oncomment={() => {}} onrefine={() => {}} onspec={() => {}} onstart={() => {}} onclose={() => {}} />
			</div>
			<div class="h-[520px] w-full overflow-hidden rounded-panel border border-line" data-demo="review-working">
				<PrototypeReview title="Bulk select in the asset library" rounds={[2]} round={2} current={2} screens={SCREENS.slice(0, 3)} screenId="delete" comments={[{ ...OPEN[0]!, sent: true }]} history={[]} total={1} working={{ caption: "Editing round-3/delete.html" }} canEdit draft="" onround={() => {}} onscreen={() => {}} ondraft={() => {}} oncomment={() => {}} onlog={() => {}} onclose={() => {}} />
			</div>
			<div class="h-[520px] w-full overflow-hidden rounded-panel border border-line" data-demo="review-asking">
				<PrototypeReview title="Bulk select in the asset library" rounds={[2]} round={2} current={2} screens={SCREENS.slice(0, 3)} screenId="delete" comments={[{ ...OPEN[0]!, sent: true }]} history={[]} total={1} asking={{ questions: ["Should Delete ask for confirmation, or offer Undo afterwards?"] }} canEdit draft="" onround={() => {}} onscreen={() => {}} ondraft={() => {}} oncomment={() => {}} onlog={() => {}} onanswer={() => (note = "answer")} onclose={() => {}} />
			</div>
		</div>
	{/snippet}
</Demo>

<Demo name="PrototypeForm" note="what a prototype starts from: what to mock, the page it starts from, and whether a phone size is wanted; from a selection it names the blocks it is made from">
	{#snippet children()}
		<div class="w-[400px] max-w-full"><PrototypeForm what="" from="" phone={false} onwhat={() => {}} onfrom={() => {}} onphone={() => {}} onsubmit={() => {}} /></div>
		<div class="w-[400px] max-w-full">
			<PrototypeForm what="Selecting several assets and deleting them at once" from="app.northport.dev/assets" phone blocks={["Bulk select in the asset library", "Support thread #4471"]} onwhat={() => {}} onfrom={() => {}} onphone={() => {}} onsubmit={() => (note = "make the prototype")} />
		</div>
	{/snippet}
</Demo>

<Demo name="PrototypeHeader" note="the head of a prototype's page: kept screens and what it was made from, where it stands (in review, a round in the making, spec written, in a project, done), the round switcher (with a round in the making), Used in, and its three actions; on a phone one row · round {pageRound} · {note}">
	{#snippet children()}
		<div class="w-[720px] max-w-full" data-demo="prototype-header">
			<PrototypeHeader title="Board rethink" subtitle="Prototype · 4 of 6 screens kept · made from Launch and 3 images" round={pageRound} rounds={[22, 23, 24]} stage={{ label: "In a project", tone: "info", detail: "Board rethink · Working", target: "project:p" }} usedIn={[{ id: "doc:launch", kind: "doc", label: "Launch" }, { id: "spec:s", kind: "spec", label: "Spec" }, { id: "project:p", kind: "project", label: "Project" }]} onround={(n) => (pageRound = n)} onused={(id) => (note = `open ${id}`)} oninsert={() => (note = "insert into a doc")} onstart={() => (note = "start work")} onspec={() => (note = "write spec")} />
		</div>
		<div class="w-[720px] max-w-full" data-demo="prototype-header-making">
			<PrototypeHeader title="Board rethink" subtitle="Prototype · round 25 in the making · made from Launch and 3 images" round={25} rounds={[23, 24, 25]} making={25} stage={{ label: "Making round 25", tone: "info", detail: "The agent is at work on the next round" }} usedIn={[]} onround={() => {}} oninsert={() => {}} onstart={() => {}} onspec={() => {}} />
		</div>
		<div class="w-[390px] max-w-full rounded-panel border border-line" data-demo="prototype-header-phone">
			<PrototypeHeader phone title="Board rethink" subtitle="Prototype · 4 of 6 screens kept" short="4 of 6 kept · 4 comments" round={24} rounds={[23, 24]} stage={{ label: "In review", tone: "warn", detail: "4 comments to send with Refine" }} usedIn={[]} onround={() => {}} oninsert={() => {}} onstart={() => {}} />
		</div>
	{/snippet}
</Demo>

<Demo name="PrototypeScreenCard" note="a screen in a prototype's grid: Reworked / Carried over / New against the round before, its comment count (or + for the first), Kept / Not kept (dimmed), and a screen being reworked from its comments · {note}">
	{#snippet children(theme)}
		<div class="grid w-full max-w-[760px] grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3 pb-[300px]" data-demo="screen-cards">
			{#each CARDS as card (card.id)}
				<PrototypeScreenCard
					{card}
					commentsOpen={theme === "light" && openComments === card.id}
					onopen={() => (note = `open ${card.name}`)}
					oncomments={() => (openComments = openComments === card.id ? null : card.id)}
					onkept={(next) => (kept = { ...kept, [card.id]: next })}
					popover={theme === "light" && openComments === card.id ? cardComments : undefined}
				/>
			{/each}
			<PrototypeScreenCard card={{ id: "preview", name: "C · Preview", src: shot("folder"), comments: 1, kept: true, reworking: 1 }} onopen={() => {}} oncomments={() => {}} onkept={() => {}} />
		</div>
		{#snippet cardComments()}
			<ScreenComments title="A · Page" comments={PAGE_COMMENTS} placeholder="Reply, or comment on A · Page" draft={pageDraft} {replyTo} style="left:calc(100% - 24px);top:calc(100% - 8px)" ondraft={(text) => (pageDraft = text)} onsubmit={() => ((note = `comment: ${pageDraft}`), (pageDraft = ""))} onreply={(id) => (replyTo = id ? { id, author: PAGE_COMMENTS.find((c) => c.id === id)?.author ?? "" } : null)} onclose={() => (openComments = null)} />
		{/snippet}
	{/snippet}
</Demo>

<Demo name="ScreenComments" note="the comments of one screen: numbered, with author and age, the agent's reply under a comment, Reply, and one field; read-only on an earlier round; with nothing yet">
	{#snippet children()}
		<div class="relative h-[340px] w-[360px] max-w-full" data-demo="screen-comments">
			<ScreenComments title="A · Page" comments={PAGE_COMMENTS} placeholder="Reply, or comment on A · Page" draft="" style="left:0;top:0" ondraft={() => {}} onsubmit={() => {}} onreply={() => {}} onclose={() => {}} />
		</div>
		<div class="relative h-[220px] w-[360px] max-w-full" data-demo="screen-comments-read-only">
			<ScreenComments title="B · Compose" comments={PAGE_COMMENTS.slice(1)} placeholder="" draft="" canEdit={false} style="left:0;top:0" ondraft={() => {}} onsubmit={() => {}} onclose={() => {}} />
		</div>
		<div class="relative h-[160px] w-[360px] max-w-full" data-demo="screen-comments-empty">
			<ScreenComments title="Comment 3" comments={[]} placeholder="Comment here" draft="" empty="What should change here?" style="left:0;top:0" ondraft={() => {}} onsubmit={() => {}} onclose={() => {}} />
		</div>
	{/snippet}
</Demo>

<Demo name="PrototypeScreenView" note="one screen large: All screens, 1 of 3, the strip, arrows, its comments and Kept, and numbered pins over a ZoomImage (wheel, pinch, + / − / 0 or the controls zoom, a drag moves it; pins stay on their spot at their size, the open pin's comments sit beside it on screen); a hint and a cursor label say clicking the picture without dragging places a pin; under it the zoom controls and a field that comments on the whole screen · {note}">
	{#snippet children(theme)}
		<div class="w-[760px] max-w-full" data-demo="screen-view">
			<PrototypeScreenView
				name="A · Page"
				src={shot("selected")}
				index={1}
				total={3}
				thumbs={CARDS.map((card) => ({ id: card.id, name: card.name, src: card.src, kept: card.kept }))}
				currentId="page"
				pins={PINS}
				openPin={theme === "light" ? (PINS.find((pin) => pin.id === pinOpen) ?? null) : null}
				comments={2}
				kept
				pageHref="#"
				onall={() => (note = "all screens")}
				onscreen={(id) => (note = `screen ${id}`)}
				onpick={(x, y) => (note = `pin at ${Math.round(x * 100)}%, ${Math.round(y * 100)}%`)}
				onpin={(id) => (pinOpen = pinOpen === id ? null : id)}
				oncomments={() => {}}
				onkept={() => {}}
				popover={pinComment}
				draft={screenDraft}
				ondraft={(text) => (screenDraft = text)}
				oncomment={() => ((note = `comment on the screen: ${screenDraft}`), (screenDraft = ""))}
			/>
			{#snippet pinComment(style: string)}
				<ScreenComments title={`Comment ${PINS.find((pin) => pin.id === pinOpen)?.n ?? 1}`} comments={PAGE_COMMENTS.filter((c) => c.id === pinOpen)} placeholder="Reply, or comment on Comment 1" draft="" {style} ondraft={() => {}} onsubmit={() => {}} onclose={() => (pinOpen = null)} />
			{/snippet}
		</div>
	{/snippet}
</Demo>
