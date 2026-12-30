/** Demo data more than one story uses: agents, people, the demo org's organisations and workspaces, and a domain's DNS records. */
import type { NavMenuAction, StatusTone } from "@yard/shared/ui";

export const AGENTS = [
	{ id: "claude", label: "Claude Code", connected: true, models: [{ id: "opus", label: "Opus 5.5" }, { id: "sonnet", label: "Sonnet 5" }] },
	{ id: "codex", label: "Codex", connected: true, models: [{ id: "gpt", label: "GPT-6.1" }] },
	{ id: "cursor", label: "Cursor", connected: false, models: [{ id: "auto", label: "Auto" }] },
];

export const PEOPLE = [
	{ id: "u1", label: "Hannah Lee", handle: "Hannah" },
	{ id: "u2", label: "Sam Ortiz", handle: "Sam" },
];

export const ORGS = [
	{ id: "o1", name: "Northport Studio", href: "#ContextSwitcher", detail: "Admin · 6 workspaces", current: true },
	{ id: "o2", name: "Harbor Labs", href: "#ContextSwitcher", detail: "Member" },
	{ id: "o3", name: "Henrik's sandbox", href: "#ContextSwitcher", detail: "Owner" },
];

export const WORKSPACES = [
	{ id: "w1", name: "Asset library", detail: "3 projects, northport/atlas", status: { label: "Needs input", tone: "warn" as StatusTone }, current: true },
	{ id: "w2", name: "Billing revamp", detail: "2 projects, northport/billing", status: { label: "Working", tone: "info" as StatusTone } },
	{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Computer offline", tone: "danger" as StatusTone }, icon: "lock" as const },
];

/** The context switcher's actions. */
export const CONTEXT_ACTIONS: NavMenuAction[] = [
	{ id: "new", label: "New workspace", icon: "plus" },
	{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "settings" },
	{ id: "repositories", label: "Repositories", icon: "book-marked" },
];

/** What a domain needs in DNS before a computer serves it. */
export const dnsRecords = (domain: string, token: string) => [
	{ type: "TXT" as const, name: `_yard-verify.${domain}`, value: `yard-verify=${token}`, purpose: "Proves this computer may serve the domain." },
	{ type: "A" as const, name: domain, value: null, purpose: "The domain itself → the computer (A/AAAA, or a CNAME to it)." },
	{ type: "A" as const, name: `*.${domain}`, value: null, purpose: "Every app under it → the same machine." },
];
