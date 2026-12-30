/** The API of the Pinned page (`PinsPage`): the org pins routes, and `pins.changed` on the person's channel. */
import { api, unwrap } from "#lib/api.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import type { PinsApi } from "./pins.svelte.ts";

export function httpPins(toast?: PinsApi["toast"]): PinsApi {
	return {
		toast,
		list: async (org) => (await unwrap(api.GET("/v1/orgs/{org}/pins", { params: { path: { org } } }))).pins,
		create: async (org, entityKey, projectId) => unwrap(api.POST("/v1/orgs/{org}/pins", { params: { path: { org } }, body: { entityKey, projectId } })),
		remove: async (id) => void (await unwrap(api.DELETE("/v1/pins/{id}", { params: { path: { id } } }))),
		reorder: async (orgId, ids) => void (await unwrap(api.POST("/v1/pins/reorder", { body: { orgId, ids } }))),
		follow: (user, org, onchange) => subscribeTopic("user", user, ["pins.changed"], (event) => event.payload.orgId === org && onchange()),
	};
}
