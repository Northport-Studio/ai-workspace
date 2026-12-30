/**
 * The top bar's breadcrumbs (plan F39): Org › Project › App › Object, each step with a menu of its siblings (the
 * other orgs, the other projects, the other apps, the object's neighbours). An org-wide app (Inbox, Chat) has no
 * project step; Home is Org › Project. Pure: the shell's state is read by the caller.
 */
import { ALL, PLACES, type Scope } from "../places.ts";

export interface CrumbChoice {
	label: string;
	href: string;
	current: boolean;
	hue?: number | null;
}

export interface ShellCrumb {
	label: string;
	href?: string;
	hue?: number | null;
	/** The step's siblings; empty: no menu. */
	menu: CrumbChoice[];
	/** The menu's name for assistive technology ("Switch project"). */
	menuLabel: string;
}

export interface CrumbObject {
	title: string;
	href?: string;
	siblings?: CrumbChoice[];
}

export interface CrumbInput {
	org: { slug: string; name: string } | null;
	orgs: readonly { slug: string; name: string }[];
	scopes: readonly { scope: Scope; name: string; hue: number | null }[];
	/** The page's scope; null on an org-wide app. */
	scope: Scope | null;
	/** The scope links are made for (the page's, or the last one used). */
	linkScope: Scope;
	app: string;
	hrefOf: (app: string, scope?: Scope) => string;
	scopeHref: (scope: Scope) => string;
	object?: CrumbObject | null;
}

export function shellCrumbs(input: CrumbInput): ShellCrumb[] {
	const { org, app } = input;
	if (!org) return [];
	const out: ShellCrumb[] = [];
	out.push({
		label: org.name,
		href: input.hrefOf("home", ALL),
		menu: input.orgs.length > 1 ? input.orgs.map((o) => ({ label: o.name, href: `/${o.slug}`, current: o.slug === org.slug })) : [],
		menuLabel: "Switch organisation",
	});
	const place = PLACES.find((p) => p.id === app);
	const scoped = !place || place.level === "scope";
	if (scoped && input.scope !== null) {
		const here = input.scopes.find((s) => s.scope === input.scope);
		out.push({
			label: here?.name ?? input.scope,
			href: input.hrefOf("home", input.scope),
			hue: here?.hue ?? null,
			menu: input.scopes.map((s) => ({ label: s.name, href: input.scopeHref(s.scope), current: s.scope === input.scope, hue: s.hue })),
			menuLabel: "Switch project",
		});
	}
	if (place && app !== "home") {
		const siblings = PLACES.filter((p) => p.id !== "home" && (p.level === place.level || place.level === "scope"));
		out.push({
			label: place.label,
			href: input.hrefOf(app, input.scope ?? input.linkScope),
			menu: siblings.map((p) => ({ label: p.label, href: input.hrefOf(p.id, input.scope ?? input.linkScope), current: p.id === app })),
			menuLabel: "Switch app",
		});
	}
	if (input.object) out.push({ label: input.object.title, href: input.object.href, menu: input.object.siblings ?? [], menuLabel: `Other ${place?.label.toLowerCase() ?? "objects"}` });
	// The last step is where the page is: not a link.
	const last = out.at(-1);
	if (last) delete last.href;
	return out;
}
