import {
  fetchAndCacheSource,
  getClientSnapshot,
  sendJson,
  type ApiRequestLike,
  type ApiResponseLike,
} from "../lib/oracle.ts";

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  const snapshot = await fetchAndCacheSource(false);
  sendJson(res, 200, getClientSnapshot(snapshot));
}
