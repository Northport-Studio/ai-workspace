/** How the home page shows `DEMO_VIDEO.url`: nothing yet, a file for `<video>`, or a hosted player to embed. */
export type VideoSource = { kind: "none" } | { kind: "file"; src: string } | { kind: "embed"; src: string };

export function videoSource(url: string): VideoSource {
	const value = url.trim();
	if (!value) return { kind: "none" };
	let parsed: URL;
	try {
		parsed = new URL(value, "https://useyard.app");
	} catch {
		return { kind: "none" };
	}
	const host = parsed.hostname.replace(/^www\./, "");
	if (host === "youtube.com" || host === "youtu.be") {
		const id = host === "youtu.be" ? parsed.pathname.slice(1) : (parsed.searchParams.get("v") ?? parsed.pathname.split("/").pop() ?? "");
		return { kind: "embed", src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` };
	}
	if (host === "vimeo.com") return { kind: "embed", src: `https://player.vimeo.com/video/${encodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "")}` };
	if (host === "loom.com") return { kind: "embed", src: `https://www.loom.com/embed/${encodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "")}` };
	if (host === "player.vimeo.com" || parsed.pathname.includes("/embed/")) return { kind: "embed", src: parsed.href };
	return { kind: "file", src: value };
}
