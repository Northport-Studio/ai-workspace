import { ApiRequestError, createApiClient, settle, unwrap } from "@horus/shared/client";
import { API_URL } from "./env.ts";

/** Typed API client. Every call goes straight to the API origin with cookies. */
export const api = createApiClient({ baseUrl: API_URL });

export { ApiRequestError, settle, unwrap };
