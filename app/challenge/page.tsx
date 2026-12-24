import type { Metadata } from "next";
import { ChallengePageClient } from "@/components/ChallengePageClient";

export const metadata: Metadata = {
  title: "r/wallstreetbetsGER 100k Trading Challenge · Leaderboard",
  description:
    "Jeder startet mit $100.000 virtuellem Kapital, 5× Hebel und echten Live-Kursen. Trag deinen Reddit-Usernamen ein und tritt im Live-Leaderboard an.",
};

export default function ChallengePage() {
  return <ChallengePageClient />;
}
