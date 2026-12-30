import { apiGroups, apiSchemas, errorBody } from "#lib/docs/api-reference.ts";
import { docBacklinks, docPage, neighbours } from "#lib/docs/docs.ts";
import type { PageLoad } from "./$types";

// The reference is read in the load so it lands in this page's data only, not in every docs page's script.
export const load: PageLoad = () => ({ page: docPage("api")!, groups: apiGroups(), schemas: apiSchemas(), errorFields: errorBody(), backlinks: docBacklinks("api"), ...neighbours("api") });
