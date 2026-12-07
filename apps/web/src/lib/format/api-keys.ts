import type { components } from "@yard/shared/client";

type ApiKeyScope = components["schemas"]["ApiKey"]["scopes"][number];

export const SCOPE_INFO: Record<ApiKeyScope, { label: string; hint: string }> = {
	read: { label: "Read", hint: "List and open organizations, workspaces, files and chats" },
	write: { label: "Write", hint: "Change things: files, canvases, chats, settings the owner may change" },
	runners: { label: "Computers", hint: "Register and manage computers" },
	admin: { label: "Instance admin", hint: "The /admin routes; only for instance admins' personal keys" },
};

export const EXPIRY_OPTIONS = [
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
	{ value: "365", label: "1 year" },
	{ value: "never", label: "Never" },
];

export const GRACE_OPTIONS = [
	{ value: "0", label: "Stop the old secret now" },
	{ value: "1", label: "Keep it working for 1 hour" },
	{ value: "24", label: "Keep it working for 24 hours" },
	{ value: "168", label: "Keep it working for 7 days" },
];
