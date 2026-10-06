import { HubSocket } from "@yard/shared/realtime";
import { WS_URL } from "#lib/env.ts";
import { routePrivateDocs } from "./direct-docs.ts";

/** The tab's one realtime connection. Started by the workspace layout; subscriptions are added by whoever needs them. */
export const hub = new HubSocket({ url: `${WS_URL}/ws` });

// A private workspace's documents go to its runner over the direct session, not to the API.
routePrivateDocs(hub);
