/** The words of a prototype screen's page, read as text: nothing of the page runs, and it is shown as plain text. */
const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,button,a,label,td,th,summary,figcaption,blockquote,[role=button]";

export function wordsOfPage(html: string, max = 200): string[] {
	const page = new DOMParser().parseFromString(html, "text/html");
	for (const gone of page.querySelectorAll("script,style,noscript,template,svg")) gone.remove();
	const seen = new Set<string>();
	for (const el of page.body?.querySelectorAll(BLOCKS) ?? []) {
		// The innermost that says it: a list item with a link in it is said once.
		if (el.querySelector(BLOCKS)) continue;
		const text = el.textContent?.replace(/\s+/g, " ").trim();
		if (text) seen.add(text);
		if (seen.size >= max) break;
	}
	return [...seen];
}
