import type { NextRequest } from "next/server";
import { forgotPasswordForm } from "@/lib/server/accountHttp";

export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  return forgotPasswordForm(request);
}
