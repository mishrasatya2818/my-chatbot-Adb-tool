import {
  handleChatRequest,
  sendJson,
  type ApiRequestLike,
  type ApiResponseLike,
} from "../lib/oracle.ts";

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    sendJson(res, 405, { error: "Method not allowed" });
    return;
  }

  await handleChatRequest(req, res);
}
