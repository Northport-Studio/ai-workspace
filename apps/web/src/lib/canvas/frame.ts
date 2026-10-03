/**
 * What a link block showing its page ("Show page") puts in its frame. Only web addresses are framed, and never one
 * of Yard's own origins (the app, the API): the frame's sandbox lets the page run script with its own origin, and a
 * page of the embedding origin with both could reach into the app and lift its own sandbox. A plain http page cannot
 * be framed in an app served over https (the browser blocks mixed content). A site whose headers refuse frames
 * (`frameable: false`, read with its preview) is not tried.
 */
export type FrameRefusal = "refused" | "insecure" | "invalid" | "own";

export function frameTarget(block: { url: string; frameable?: boolean }, own: { app: string; api: string }): { src: string } | { reason: FrameRefusal } {
	let url: URL;
	try {
		url = new URL(block.url.trim());
	} catch {
		return { reason: "invalid" };
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return { reason: "invalid" };
	const origin = (value: string) => {
		try {
			return new URL(value).origin;
		} catch {
			return null;
		}
	};
	if (url.origin === origin(own.app) || url.origin === origin(own.api)) return { reason: "own" };
	if (url.protocol === "http:" && own.app.startsWith("https:")) return { reason: "insecure" };
	if (block.frameable === false) return { reason: "refused" };
	return { src: url.href };
}

/** What a link block showing its page says instead, for each reason. */
export const FRAME_NOTICE: Record<FrameRefusal, string> = {
	refused: "This site does not allow being shown inside other pages.",
	insecure: "This page is not served over https, so it cannot be shown here.",
	invalid: "That link is not a web address.",
	own: "Pages of Yard itself are not shown inside a block.",
};
