import type { IconName } from "@yard/shared/ui/icons.ts";

/** The sections of the instance admin pages, under `/admin`: the admin sidebar, the palette's "Admin" rows and the Settings menu's instance admin scope. */
export const ADMIN_SECTIONS = [
	{ id: "", label: "Overview", icon: "layout-dashboard" },
	{ id: "orgs", label: "Organizations", icon: "building-2" },
	{ id: "users", label: "People", icon: "users" },
	{ id: "runners", label: "Computers", icon: "server" },
	{ id: "public-hosting", label: "Public hosting", icon: "globe" },
	{ id: "storage", label: "Storage", icon: "hard-drive" },
	{ id: "usage", label: "AI usage", icon: "bot" },
	{ id: "feedback", label: "Feedback", icon: "message-square" },
	{ id: "email", label: "Email", icon: "mail" },
	{ id: "audit", label: "Audit log", icon: "scroll-text" },
	{ id: "system", label: "System", icon: "settings" },
] as const satisfies readonly { id: string; label: string; icon: IconName }[];

export type AdminSection = (typeof ADMIN_SECTIONS)[number];

/** `/admin` for the overview, `/admin/<id>` for the rest. */
export const adminHref = (id: string): string => (id ? `/admin/${id}` : "/admin");

/** The section a path is in (`/admin/users/` is People); the overview for `/admin` and anything unknown. */
export function adminSection(pathname: string): AdminSection {
	const id = pathname.replace(/\/+$/, "").split("/")[2] ?? "";
	return ADMIN_SECTIONS.find((s) => s.id === id) ?? ADMIN_SECTIONS[0];
}

/** One palette row of an admin section (the global palette's search mode, while an admin page is open). */
export interface AdminPaletteRow {
	id: string;
	label: string;
	icon: IconName;
	group: string;
	type: string;
	href: string;
}

/** The sections that match what is typed (all of them while nothing is), as palette rows under "Admin". */
export function adminPaletteRows(query: string): AdminPaletteRow[] {
	const q = query.trim().toLowerCase();
	return ADMIN_SECTIONS.filter((s) => !q || s.label.toLowerCase().includes(q) || s.id.includes(q) || (!s.id && "admin overview".includes(q))).map((s) => ({
		id: `admin:${s.id || "overview"}`,
		label: s.label,
		icon: s.icon,
		group: "Admin",
		type: "Admin",
		href: adminHref(s.id),
	}));
}
