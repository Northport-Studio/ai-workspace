/**
 * What an address asks of Org → Machines (O20), where the old addresses land (`@yard/shared/redirects`): `?connect`
 * (the old "Connect a machine") opens "+ Add machine…"; `?machine=<id>&tab=<tab>` (the old `?runner=<id>&runner-tab=`)
 * opens that machine on the tab's row, its Hosting dialog for `hosting`; `?tab=hosting` on the list (the old
 * `/[org]/hosters`) opens the one machine that can host, or asks which. Pure: the system applies it and takes the
 * params it used out of the address, so a reload does not ask again.
 */

/** The old runner tabs (`#lib/runners/settings-param.ts`) and the row of a machine's detail each lands on. */
export const TAB_ROWS: Readonly<Record<string, string>> = {
	general: "[data-machine-detail]",
	agents: "[data-machine-agents]",
	queue: "[data-machine-agents]",
	network: "[data-machine-direct]",
	security: "[data-machine-token]",
	official: "[data-machine-detail]",
	hosting: "[data-machine-hosting]",
};

export type MachineLanding =
	/** Open "+ Add machine…". */
	| { kind: "add"; drop: string[] }
	/** Open the machine's Hosting dialog. */
	| { kind: "hosting"; machineId: string; drop: string[] }
	/** Scroll the machine's detail to the tab's row. */
	| { kind: "row"; selector: string; drop: string[] }
	/** Go to that machine's detail (the only one that can host). */
	| { kind: "go"; machineId: string }
	/** The list asks which machine to host on: the param stays, so the list shows the ask. */
	| { kind: "pick" }
	/** Only take the params out (a tab this page has no row for, a machine that cannot host). */
	| { kind: "drop"; drop: string[] };

export interface LandingFacts {
	/** The machine the address opens, null on the list. */
	machineId: string | null;
	/** The machines the caller can open the Hosting dialog of (manageable, with a runner), once known. */
	hostable: readonly string[];
}

/** What to do for `params`; null: nothing asked, or not yet (the runners are still loading). */
export function machineLanding(params: Pick<URLSearchParams, "get" | "has">, facts: LandingFacts | null): MachineLanding | null {
	if (params.has("connect")) return { kind: "add", drop: ["connect"] };
	const tab = params.get("tab");
	if (!params.has("tab")) return null;
	if (!facts) return null;
	if (!tab || !(tab in TAB_ROWS)) return { kind: "drop", drop: ["tab"] };
	const { machineId, hostable } = facts;
	if (machineId) {
		if (tab !== "hosting") return { kind: "row", selector: TAB_ROWS[tab] ?? "[data-machine-detail]", drop: ["tab"] };
		return hostable.includes(machineId) ? { kind: "hosting", machineId, drop: ["tab"] } : { kind: "drop", drop: ["tab"] };
	}
	if (tab !== "hosting") return { kind: "drop", drop: ["tab"] };
	if (hostable.length === 1 && hostable[0]) return { kind: "go", machineId: hostable[0] };
	return hostable.length ? { kind: "pick" } : { kind: "drop", drop: ["tab"] };
}

/** The address without `keys`, everything else as written (a bare `?connect` is a key too). */
export function withoutKeys(url: Pick<URL, "pathname" | "search" | "hash">, keys: readonly string[]): string {
	const kept = url.search
		.replace(/^\?/, "")
		.split("&")
		.filter((part) => part && !keys.includes(decodeURIComponent(part.split("=")[0] ?? "")));
	return `${url.pathname}${kept.length ? `?${kept.join("&")}` : ""}${url.hash}`;
}
