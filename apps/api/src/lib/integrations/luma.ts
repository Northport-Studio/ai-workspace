import { RequestError } from "@yard/shared";
import type { DriverFactory } from "./provider.ts";
import { serviceFetch } from "./provider.ts";

/** Luma's agents API: image and video generation. */
export const luma: DriverFactory = (env) => ({
	async verify(key) {
		const res = await serviceFetch("Luma", `${env.LUMA_API_URL}/files?limit=1`, { headers: { authorization: `Bearer ${key}` } });
		if (res.status === 401 || res.status === 403) throw new RequestError(400, "integration_key_refused", `Luma refused that key: ${await detail(res)}`);
		if (res.status === 402) return { warning: "Luma accepted the key, but the account has no balance left. Add funds before generating." };
		if (!res.ok) throw new RequestError(502, "integration_failed", `Luma could not be reached to check the key (${res.status}).`);
	},
});

/** Luma's error body is `{ detail }`. */
async function detail(res: Response): Promise<string> {
	const text = await res.text().catch(() => "");
	try {
		return String((JSON.parse(text) as { detail?: unknown }).detail ?? text).slice(0, 300) || `${res.status}`;
	} catch {
		return text.slice(0, 300) || `${res.status}`;
	}
}
