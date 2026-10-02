import { HubSocket } from "@horus/shared/realtime";
import { WS_URL } from "#lib/env.ts";

/** The tab's one realtime connection. Started by the workspace layout; subscriptions are added by whoever needs them. */
export const hub = new HubSocket({ url: `${WS_URL}/ws` });
