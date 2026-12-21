import TradingWorkspace from "@/components/TradingWorkspace";
import { DeploymentDate } from "./DeploymentDate";
import { resolveUrlSymbol, resolveUrlTimeframe } from "@/lib/market/symbolRoute";
import { readToolbarNotice } from "@/lib/server/toolbarNotice";

export default async function Page({ searchParams }: PageProps<"/">) {
  const query = await searchParams;
  const panel = Array.isArray(query.panel) ? query.panel[0] : query.panel;
  const rawSym = Array.isArray(query.symbol) ? query.symbol[0] : query.symbol;
  const initialSidebar = panel === "watchlist" || panel === "alerts" ? panel : undefined;
  const initialSymbol = resolveUrlSymbol(rawSym) ?? undefined;
  const initialTimeframe = resolveUrlTimeframe(query.tf ?? query.interval);
  const toolbarNotice = readToolbarNotice();
  return (
    <TradingWorkspace
      deployment={<DeploymentDate />}
      initialSidebar={initialSidebar}
      initialSymbol={initialSymbol}
      initialTimeframe={initialTimeframe}
      toolbarNotice={toolbarNotice}
    />
  );
}
