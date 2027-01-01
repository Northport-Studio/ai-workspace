/**
 * The Northport Studio sample (O45), the seed site of the Client website project template in templates/client-website.
 * The template is a static page whose files point at a copy of Pane (`pane/…`); the marketing site shows the same
 * page (routes/stories/northport) by taking its body and pointing those paths at the app's own Pane files.
 */

/** The page's body as markup: no scripts, the Pane paths swapped for `assets`. */
export function templateBody(source: string, assets: { sprite: string; yardMark: string }): string {
	const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(source)?.[1] ?? "";
	return body
		.replace(/<script\b[\s\S]*?<\/script>/gi, "")
		.replaceAll("pane/assets/icons/icons.svg", assets.sprite)
		.replaceAll("pane/assets/logo/yard-mark.svg", assets.yardMark);
}

/** The page's `<title>`. */
export function templateTitle(source: string): string {
	return /<title>([^<]*)<\/title>/i.exec(source)?.[1]?.trim() ?? "";
}
