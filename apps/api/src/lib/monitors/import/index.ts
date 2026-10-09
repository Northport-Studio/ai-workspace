import type { ImportFlowResult } from "@yard/shared/contract";
import { parseCurl } from "./curl.ts";
import { parseOpenApi } from "./openapi.ts";
import { parsePostman } from "./postman.ts";
import { finish, importFailed, MAX_IMPORT_BYTES } from "./types.ts";

/**
 * Turns a curl command, a Postman collection or an OpenAPI 3 document into flow steps (ported from
 * Internalize's flows/import). Nothing is saved: the editor shows the steps and the warnings first.
 */
export function importFlow(format: "curl" | "postman" | "openapi", source: string, name?: string): ImportFlowResult {
	if (new TextEncoder().encode(source).length > MAX_IMPORT_BYTES) importFailed(`The file is too large (${MAX_IMPORT_BYTES / 1_000_000} MB at most)`);
	if (format === "curl") return finish(parseCurl(source), name);
	if (format === "openapi") return finish(parseOpenApi(source), name);
	let json: unknown;
	try {
		json = JSON.parse(source);
	} catch {
		importFailed("The collection is not valid JSON");
	}
	return finish(parsePostman(json), name);
}
