import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TradingWorkspace from "@/components/TradingWorkspace";
import { DeploymentDate } from "../DeploymentDate";
import { resolveUrlSymbol, resolveUrlTimeframe } from "@/lib/market/symbolRoute";
import { readToolbarNotice } from "@/lib/server/toolbarNotice";
import { symbolLabel } from "@/lib/symbolId";

interface SymbolPageProps {
  params: Promise<{ symbol: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params }: SymbolPageProps): Promise<Metadata> {
  const { symbol } = await params;
  const resolved = resolveUrlSymbol(symbol);
  if (!resolved) notFound();
  return {
    title: `${symbolLabel(resolved)} · AffenTerminal`,
    description: `Live-Chart, Orderflow, Options Walls & AI Chartanalyse für ${symbolLabel(resolved)}`,
  };
}

export default async function SymbolPage({ params, searchParams }: SymbolPageProps) {
  const { symbol } = await params;
  const resolved = resolveUrlSymbol(symbol);
  if (!resolved) notFound();

  const query = await searchParams;
  const panel = Array.isArray(query.panel) ? query.panel[0] : query.panel;
  const initialSidebar = panel === "watchlist" || panel === "alerts" ? panel : undefined;
  const initialTimeframe = resolveUrlTimeframe(query.tf ?? query.interval);
  const toolbarNotice = readToolbarNotice();

  return (
    <TradingWorkspace
      deployment={<DeploymentDate />}
      initialSidebar={initialSidebar}
      initialSymbol={resolved}
      initialTimeframe={initialTimeframe}
      toolbarNotice={toolbarNotice}
    />
  );
}
