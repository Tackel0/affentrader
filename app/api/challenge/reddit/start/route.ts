import type { NextRequest } from "next/server";
import { beginRedditChallengeOAuth } from "@/lib/server/redditChallenge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return beginRedditChallengeOAuth(request);
}
