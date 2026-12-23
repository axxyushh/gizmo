import { z } from "zod";
import { ApiError, route } from "@/lib/security/api";
import { search } from "@/lib/tools/server/search";

export const runtime = "nodejs";
export const maxDuration = 30;

export const POST = route("search", 15, async (req) => {
  const body = z.object({ query: z.string().trim().min(2).max(300) }).safeParse(await req.json().catch(() => null));
  if (!body.success) throw new ApiError(400, "Give a search query between 2 and 300 characters.");
  return search(body.data.query);
});
