/** Demo data more than one story uses: people, the demo org's workspaces, and a domain's DNS records. */
import type { StatusTone } from "@yard/shared/ui";

export const PEOPLE = [
	{ id: "u1", label: "Hannah Lee", handle: "Hannah" },
	{ id: "u2", label: "Sam Ortiz", handle: "Sam" },
];

export const WORKSPACES = [
	{ id: "w1", name: "Asset library", detail: "3 projects, northport/atlas", status: { label: "Needs input", tone: "warn" as StatusTone }, current: true },
	{ id: "w2", name: "Billing revamp", detail: "2 projects, northport/billing", status: { label: "Working", tone: "info" as StatusTone } },
	{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Computer offline", tone: "danger" as StatusTone }, icon: "lock" as const },
];

/** What a domain needs in DNS before a computer serves it. */
export const dnsRecords = (domain: string, token: string) => [
	{ type: "TXT" as const, name: `_yard-verify.${domain}`, value: `yard-verify=${token}`, purpose: "Proves this computer may serve the domain." },
	{ type: "A" as const, name: domain, value: null, purpose: "The domain itself → the computer (A/AAAA, or a CNAME to it)." },
	{ type: "A" as const, name: `*.${domain}`, value: null, purpose: "Every app under it → the same machine." },
];
