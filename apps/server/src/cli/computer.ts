/**
 * `yard computer …`: the computers (runners) an organization and you can use, as Computers in Yard shows them: what
 * each has and what runs on it now. This machine's own computer is `yard status` and `yard server …`.
 */
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { explain, type Session, session, unwrap } from "./api.ts";
import { fail, has, positionals, say } from "./util.ts";
import { orgOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "workspace"];
const USAGE = `usage:
  yard computer list [--json]               The organization's computers and your own, online or not
  yard computer show <name|id> [--json]     What it has (OS, CPUs, memory, Docker, GPU, agent CLIs) and what runs on it now
Computers need an API key with the "runners" scope (yard server connect makes one).`;

const GB = 1024 ** 3;

/** One line of what a computer has: `linux x64 · 8 CPUs · 16 GB · Docker 27 · GPU … · claude, codex`. */
export function capabilityLine(c: RunnerCapabilities | null | undefined): string {
	if (!c) return "not reported yet";
	return [
		`${c.os} ${c.arch}`,
		`${c.cpus} CPUs`,
		`${Math.round(c.memBytes / GB)} GB`,
		c.docker ? `Docker ${c.docker}` : "no Docker",
		...(c.gpu.length ? [`GPU ${c.gpu.join(", ")}`] : []),
		...(c.display ? ["display"] : []),
		...(c.tools?.agents.length ? [c.tools.agents.join(", ")] : []),
	].join(" · ");
}

type Runner = Awaited<ReturnType<typeof listComputers>>[number];

async function listComputers(s: Session) {
	const org = await orgOf(s);
	const [ofOrg, mine] = await Promise.all([unwrap(s.client.GET("/v1/orgs/{org}/runners", { params: { path: { org } } })), unwrap(s.client.GET("/v1/me/runners"))]);
	const byId = new Map(ofOrg.runners.map((r) => [r.id, r]));
	for (const r of mine.runners) byId.set(r.id, r);
	return [...byId.values()];
}

const whose = (r: Runner) => (r.kind === "personal" ? (r.mine ? "yours" : `${r.owner?.name ?? "someone"}'s`) : r.kind === "org" ? "organization" : "Yard's");

export function computerCommand(): Promise<number> {
	const [action, ref] = positionals(1, VALUE_FLAGS);
	const run = async (): Promise<number> => {
		if (action === "help" || has("help")) {
			say(USAGE);
			return 0;
		}
		const s = await session();
		const all = await listComputers(s);
		if (!action || action === "list" || action === "ls") {
			if (has("json")) say(JSON.stringify(all, null, 2));
			else if (!all.length) say("no computers yet. Add this one: yard server connect");
			else for (const r of all) say(`${r.online ? "online " : "offline"}  ${r.name.padEnd(24)} ${whose(r).padEnd(14)} ${String(r.workspaceCount).padStart(3)} workspace${r.workspaceCount === 1 ? " " : "s"}  ${capabilityLine(r.capabilities)}`);
			return 0;
		}
		if (action !== "show") {
			say(USAGE);
			return 1;
		}
		if (!ref) throw new Error("usage: yard computer show <name|id>");
		const r = all.find((x) => x.id === ref) ?? all.find((x) => x.name === ref) ?? all.find((x) => x.name.toLowerCase() === ref.toLowerCase());
		if (!r) throw new Error(`no computer ${ref} here. Yours: ${all.map((x) => x.name).join(", ") || "none"}`);
		const org = await orgOf(s);
		const queue = await (r.kind === "personal" && r.mine ? s.client.GET("/v1/me/runners/{id}/queue", { params: { path: { id: r.id } } }) : s.client.GET("/v1/orgs/{org}/runners/{id}/queue", { params: { path: { org, id: r.id } } }))
			.then((res) => res.data ?? null)
			.catch(() => null);
		if (has("json")) {
			say(JSON.stringify({ ...r, queue }, null, 2));
			return 0;
		}
		const c = r.capabilities;
		say(`${r.name} (${r.id}) · ${whose(r)} · ${r.online ? "online" : `offline${r.lastSeenAt ? `, last seen ${r.lastSeenAt}` : ""}`} · Yard ${r.version ?? "?"}`);
		say(`  has        ${capabilityLine(c)}`);
		if (c) {
			say(`  host       ${c.hostname} · runs workspaces with ${c.driver === "docker" ? "Docker" : "processes (direct)"}${c.kvm ? " · KVM" : ""}${c.remoteRuns ? " · takes remote runs" : ""}`);
			if (c.tools) say(`  tools      git ${c.tools.git ?? "missing"} · git-lfs ${c.tools.gitLfs ?? "missing"} · terminals ${c.tools.terminals ? "yes" : "no"}`);
		}
		say(`  workspaces ${r.workspaceCount}`);
		if (queue) {
			const n = queue.counts;
			say(`  now        ${n.running} running · ${n.queued} queued · ${n.held} held · ${n.failed} failed · ${queue.hostedApps} hosted app${queue.hostedApps === 1 ? "" : "s"}`);
			for (const e of queue.entries) say(`    ${e.state.padEnd(8)} ${e.workspace.name}${e.container ? ` / ${e.container.title}` : ""}${e.owner ? ` · ${e.owner.name}` : ""}${e.error ? ` · ${e.error}` : ""}`);
		}
		return 0;
	};
	return run().catch((err) => {
		fail(explain(err));
		return 1;
	});
}
