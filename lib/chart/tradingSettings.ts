import type {Vela} from "@luxalgo/vela";
import {useChartStore} from "@/stores/useChartStore";
import {useWorkspaceStore} from "@/stores/useWorkspaceStore";
import {statusLineSettings} from "./statusLineSettings";
import { DEFAULT_STATUS_LINE } from "./statusLine";
import { DEFAULT_CHART_TRADING } from "@/lib/trading/chartPreferences";

export function resetWorkspaceSettings(cellId: string) {
  const workspace = useWorkspaceStore.getState();
  const cell = workspace.cells.find(item => item.id === cellId);
  if (!cell || workspace.applyingCell) return;
  const chart = useChartStore.getState();
  const active = workspace.activeId === cellId;
  // Null tells the renderer bindings to reapply the app's initial config.
  // Keep the user's separate palette for the other color scheme.
  const appearance = { ...(active ? chart.chartAppearance : cell.chartAppearance) };
  delete appearance[workspace.theme];
  const defaults = {
    chartAppearance: Object.keys(appearance).length ? appearance : null,
    chartView: null,
    seriesPreferences: null,
    statusLine: { ...DEFAULT_STATUS_LINE },
    scaleMode: "price" as const,
    logarithmic: false,
  };
  if (active) chart.set({ ...defaults, chartTrading: { ...DEFAULT_CHART_TRADING } });
  else {
    useWorkspaceStore.setState(state => ({
      cells: state.cells.map(item => item.id === cellId ? { ...item, ...defaults } : item),
    }));
    chart.set({ chartTrading: { ...DEFAULT_CHART_TRADING } });
  }
  chart.toast("Chart zurückgesetzt", "Chart-Einstellungen und Trading-Optionen verwenden wieder die Standardwerte.", "success");
}

/** Host rows inside Vela's real settings dialog, backed by the workspace's persistent preferences. */
export function installTradingSettings(chart:Vela, cellId=useWorkspaceStore.getState().activeId){
  const host=typeof document!=="undefined"?document.getElementById("native-chart-dialog-host"):null;
  if(host)chart.renderer.set({dialogHost:host});
  const status = { ...statusLineSettings(cellId), resetWorkspaceSettings: () => resetWorkspaceSettings(cellId) };
  chart.renderer.setSettingsSections([status,{id:"trading",title:"Trading",rows:[
    {kind:"heading",id:"general",label:"General"},
    {kind:"toggle",id:"buy-sell",label:"Buy/Sell buttons",get:()=>useChartStore.getState().chartTrading.showButtons,set:(showButtons:boolean)=>{const state=useChartStore.getState();state.set({chartTrading:{...state.chartTrading,showButtons}});}},
    {kind:"toggle",id:"instant",label:"Instant paper order placement",get:()=>useChartStore.getState().chartTrading.instantOrders,set:(instantOrders:boolean)=>{const state=useChartStore.getState();state.set({chartTrading:{...state.chartTrading,instantOrders}});}},
  ]}]);
}
