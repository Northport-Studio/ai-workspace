/**
 * The "Just for fun" themes. One entry here plus one stylesheet in `skins/` is a theme; deleting both removes it.
 *
 * A theme is `<html data-skin="<id>">` on top of an ordinary light or dark (`data-theme`), so Light and Dark
 * stay exactly as they are and every selector that reads `data-theme` keeps working under a skin. Skins are
 * visual only: they restyle through tokens and selectors, never through markup, state or behaviour.
 *
 * `bun test` checks that app.html's pre-paint table matches this list (keep `PREPAINT` in step).
 */
import type { Component } from "svelte";
import { aiSlopVoice } from "./voice.ts";

/** What a skin's decoration can do. Everything else in it is inert. */
export interface ThemeActions {
	/** "My Computer": the workspace's home. */
	home(): void;
	/** Recycle Bin: ask to delete this doc (the app's own confirm dialog follows). */
	deleteDoc(id: string): void;
}

export type SkinScheme = "light" | "dark" | "both";

export interface ThemeDef {
	/** The `data-skin` value and the stored choice. Lower case, no spaces. */
	id: string;
	label: string;
	description: string;
	/** Three colours for the menu's swatch: ground, surface, accent. */
	swatch: [string, string, string];
	/** `both`: has a light and a dark of its own, following System / Light / Dark. */
	scheme: SkinScheme;
	/** The page's ground before the skin's stylesheet is in (pre-paint), per scheme. */
	ground: { light: string; dark?: string };
	/** The stylesheet, fetched the first time the theme is shown. */
	css: () => Promise<unknown>;
	/** Decoration around the doc (desktop icons, a dock, a side column): a stateless component. */
	decor?: () => Promise<{ default: Component<{ actions: ThemeActions }> }>;
	/** Re-voices the assistant's prose in the chat. Never files, commits, specs or what is sent. */
	voice?: (text: string) => string;
}

export const THEMES: readonly ThemeDef[] = [
	{
		id: "win98",
		label: "Windows 98",
		description: "Teal desktop, bevelled grey windows, a Recycle Bin that works.",
		swatch: ["#008080", "#c0c0c0", "#000080"],
		scheme: "light",
		ground: { light: "#008080" },
		css: () => import("./skins/win98.css"),
		decor: () => import("./decor/Win98.svelte"),
	},
	{
		id: "aislop",
		label: "AI Slop",
		description: "Purple gradients, sparkles and a very enthusiastic assistant.",
		swatch: ["#faf5ff", "#ffffff", "#8b5cf6"],
		scheme: "light",
		ground: { light: "#faf5ff" },
		css: () => import("./skins/aislop.css"),
		decor: () => import("./decor/AiSlop.svelte"),
		voice: aiSlopVoice,
	},
	{
		id: "minimal",
		label: "Minimal",
		description: "Quiet and airy: hairlines, one ink colour, a lot of space.",
		swatch: ["#ffffff", "#fafafa", "#111111"],
		scheme: "light",
		ground: { light: "#ffffff" },
		css: () => import("./skins/minimal.css"),
	},
	{
		id: "saas",
		label: "SaaS (Linear / Stripe)",
		description: "Crisp indigo, soft borders, tight type. Has its own light and dark.",
		swatch: ["#f7f8fa", "#ffffff", "#5e6ad2"],
		scheme: "both",
		ground: { light: "#f7f8fa", dark: "#0e0f12" },
		css: () => import("./skins/saas.css"),
	},
	{
		id: "web90s",
		label: "1990s web",
		description: "GeoCities: tiled background, blue links, a marquee and a hit counter.",
		swatch: ["#000080", "#ffffcc", "#0000ee"],
		scheme: "light",
		ground: { light: "#000080" },
		css: () => import("./skins/web90s.css"),
		decor: () => import("./decor/Web90s.svelte"),
	},
	{
		id: "web2000s",
		label: "2000s web",
		description: "Web 2.0: glossy buttons, gradients, drop shadows and a tag cloud.",
		swatch: ["#e8f0fa", "#ffffff", "#3b7bd4"],
		scheme: "light",
		ground: { light: "#e8f0fa" },
		css: () => import("./skins/web2000s.css"),
		decor: () => import("./decor/Web2000s.svelte"),
	},
	{
		id: "web2010s",
		label: "2010s web (flat)",
		description: "Flat design: bright solid colours, no shadows, a cookie banner.",
		swatch: ["#ecf0f1", "#ffffff", "#1abc9c"],
		scheme: "light",
		ground: { light: "#ecf0f1" },
		css: () => import("./skins/web2010s.css"),
		decor: () => import("./decor/Web2010s.svelte"),
	},
	{
		id: "terminal",
		label: "Terminal",
		description: "Green phosphor on black, monospace everywhere.",
		swatch: ["#000000", "#0a0f0a", "#33ff66"],
		scheme: "dark",
		ground: { light: "#000000" },
		css: () => import("./skins/terminal.css"),
		decor: () => import("./decor/Terminal.svelte"),
	},
	{
		id: "aqua",
		label: "Mac OS X Aqua",
		description: "Pinstripes, glassy gel buttons and a Dock.",
		swatch: ["#dfe5ee", "#f3f5f8", "#3d8ff0"],
		scheme: "light",
		ground: { light: "#dfe5ee" },
		css: () => import("./skins/aqua.css"),
		decor: () => import("./decor/Aqua.svelte"),
	},
	{
		id: "enterprise",
		label: "Corporate enterprise (2012)",
		description: "Dense grey panels, a navy ribbon and a session timeout.",
		swatch: ["#d9dde2", "#f4f5f7", "#1f3d6b"],
		scheme: "light",
		ground: { light: "#d9dde2" },
		css: () => import("./skins/enterprise.css"),
		decor: () => import("./decor/Enterprise.svelte"),
	},
	{
		id: "xmin",
		label: "Extreme minimal",
		description: "As if the stylesheet never loaded: browser defaults only.",
		swatch: ["#ffffff", "#ffffff", "#0000ee"],
		scheme: "light",
		ground: { light: "#ffffff" },
		css: () => import("./skins/xmin.css"),
	},
];

export type ThemeId = string;

export const themeById = (id: string | null | undefined): ThemeDef | undefined => THEMES.find((theme) => theme.id === id);
export const isThemeId = (value: unknown): value is ThemeId => typeof value === "string" && THEMES.some((theme) => theme.id === value);
