import type { NextRequest } from "next/server";
import { resetPasswordForm } from "@/lib/server/accountHttp";

export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  return resetPasswordForm(request);
}
