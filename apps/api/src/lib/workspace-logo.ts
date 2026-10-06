import { RequestError } from "@yard/shared";

/** Largest logo kept, decoded. A logo travels with every workspace listing, so it stays small (256 px is plenty). */
export const LOGO_MAX_BYTES = 128 * 1024;
const DATA_URL = /^data:(image\/(?:png|webp|jpeg|gif));base64,([A-Za-z0-9+/]+={0,2})$/;

/** A logo as stored: a `data:` URL of a raster image no bigger than `LOGO_MAX_BYTES`. SVG is refused (it is code). */
export function checkLogo(dataUrl: string): string {
	const match = DATA_URL.exec(dataUrl);
	if (!match) throw new RequestError(400, "invalid_logo", "A logo must be a PNG, WebP, JPEG or GIF image.");
	const bytes = Math.floor((match[2]!.length * 3) / 4) - (match[2]!.endsWith("==") ? 2 : match[2]!.endsWith("=") ? 1 : 0);
	if (bytes > LOGO_MAX_BYTES) throw new RequestError(400, "invalid_logo", `A logo can be at most ${LOGO_MAX_BYTES / 1024} KB; pick a smaller picture.`);
	return dataUrl;
}

/**
 * The picture of a repository's owner on GitHub (the organization or person), as a logo. Only GitHub's avatar host is
 * asked, for a name checked to be a GitHub login: nothing from a request decides where this goes.
 */
export async function githubOwnerLogo(fullName: string, fetcher: typeof fetch = fetch): Promise<string> {
	const owner = fullName.split("/")[0] ?? "";
	if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) throw new RequestError(400, "invalid_logo", "That repository has no owner on GitHub.");
	let res: Response;
	try {
		res = await fetcher(`https://avatars.githubusercontent.com/${owner}?s=256`, { signal: AbortSignal.timeout(5_000), redirect: "follow" });
	} catch (err) {
		throw new RequestError(502, "github_unreachable", `Could not load the picture from GitHub: ${err instanceof Error ? err.message : String(err)}`);
	}
	const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
	if (!res.ok || !/^image\/(png|webp|jpeg|gif)$/.test(type)) throw new RequestError(502, "github_error", "GitHub did not send a picture for that repository's owner.");
	const body = new Uint8Array(await res.arrayBuffer());
	if (body.byteLength > LOGO_MAX_BYTES) throw new RequestError(502, "github_error", "The picture on GitHub is too large to use as a logo.");
	return `data:${type};base64,${Buffer.from(body).toString("base64")}`;
}
