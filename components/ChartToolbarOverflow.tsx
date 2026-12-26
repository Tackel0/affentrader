"use client";
import {useState} from "react";
import {MoreHorizontal,Plus,Bell,BellPlus,ChevronsLeft,SlidersHorizontal,Camera,Maximize,PanelRight,Undo2,Redo2,CalendarDays,Wallet,ListTree,Star,LayoutGrid,Terminal,Menu,Download,Coffee,ArrowUpRight,Focus} from "lucide-react";
import {IconButton} from "./ui";
import {useDismiss,LayoutMenu,SavedLayoutsMenu,IndicatorTemplateMenu} from "./WorkspaceMenus";
import {PatternsButton} from "./ChartTools";
import {OptionsWallsButton} from "./OptionsWallsButton";
import {AiChartAnalysisButton} from "./AiChartAnalysisButton";
import {ChartCoverageMenuItem} from "./ChartCoverage";
import {currentPriceAlertDraft} from "@/lib/alerts/priceDraft";
import {useChartStore} from "@/stores/useChartStore";
import {useWorkspaceStore} from "@/stores/useWorkspaceStore";
export function ChartToolbarOverflow({toggleSidebar, phone, tablet = false}:{
  toggleSidebar:()=>void;
  tablet?: boolean;
  phone?: {
    showRanges: () => void;
    tradingOpen: boolean;
    toggleTrading: () => void;
    openObjects?: () => void;
    openAlerts: () => void;
    openModules: () => void;
    openTerminal: () => void;
    openMainMenu: () => void;
    alertCount: number;
    supportUrl?: string;
    paypalUrl?: string;
  };
}){
  const [open,setOpen]=useState(false),ref=useDismiss(open,()=>setOpen(false));
  const replay = useWorkspaceStore((s) => s.replay.active);
  const focusMode = useWorkspaceStore((s) => s.focusMode);
  const tradingButtons = useChartStore(s => s.chartTrading.showButtons);
  const favoriteCount = useChartStore(s => s.drawingPreferences.favorites.length);
  const command=(kind:"settings"|"snapshot"|"undo"|"redo")=>{setOpen(false);useChartStore.getState().set({command:{kind,id:Date.now()}});};
  return <div ref={ref} className="toolbar-mobile-overflow">
    <IconButton label="More chart controls" aria-expanded={open} aria-haspopup="true" onClick={()=>setOpen(!open)}><MoreHorizontal size={21}/></IconButton>
    {open?<div className="tv-popover mobile-chart-controls" aria-label="Additional chart controls">
      {phone ? <>
        <div className="phone-hub-grid" role="group" aria-label="Schnellzugriff">
          <button type="button" className="phone-hub-tile" aria-label="Alarm erstellen" onClick={()=>{setOpen(false);useChartStore.getState().set({alertDraft:currentPriceAlertDraft()});}}>
            <BellPlus size={18}/>
            <span>Neuer Alarm</span>
          </button>
          <button type="button" className="phone-hub-tile" aria-label="Alerts" onClick={()=>{setOpen(false);phone.openAlerts();}}>
            <Bell size={18}/>
            <span>Alerts</span>
            {phone.alertCount ? <em className="phone-hub-badge">{phone.alertCount}</em> : null}
          </button>
          <button type="button" className="phone-hub-tile" aria-label="Schwebende Objektleiste" onClick={()=>{setOpen(false);useChartStore.getState().set({drawingFavoritesOpen:true});}}>
            <Star size={18}/>
            <span>{favoriteCount ? `Objekte (${favoriteCount})` : "Objekte"}</span>
          </button>
          <button type="button" className="phone-hub-tile" aria-label="More workspace panels" onClick={()=>{setOpen(false);phone.openModules();}}>
            <LayoutGrid size={18}/>
            <span>Module</span>
          </button>
          <button type="button" className="phone-hub-tile" aria-label="Terminal" onClick={()=>{setOpen(false);phone.openTerminal();}}>
            <Terminal size={18}/>
            <span>Terminal</span>
          </button>
          <button type="button" className="phone-hub-tile" aria-label="Main menu" onClick={()=>{setOpen(false);phone.openMainMenu();}}>
            <Menu size={18}/>
            <span>Menü</span>
          </button>
        </div>
        <div className="phone-hub-coffee" role="group" aria-label="Projekt unterstützen">
          <a
            className="phone-hub-coffee-link"
            aria-label="Buy me a coffee"
            href={phone.supportUrl || "https://buymeacoffee.com/tackel"}
            target="_blank"
            rel="noopener noreferrer"
            onClick={()=>setOpen(false)}
          >
            <Coffee size={15} aria-hidden="true" />
            <span className="phone-hub-coffee-label">Coffee</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
          <span className="phone-hub-coffee-divider" aria-hidden="true" />
          <a
            className="phone-hub-paypal-cta"
            href={phone.paypalUrl || "https://www.paypal.com/ncp/payment/LG9F4X575FJPS"}
            target="_blank"
            rel="noopener noreferrer"
            onClick={()=>setOpen(false)}
          >
            PayPal
            <ArrowUpRight size={12} aria-hidden="true" />
          </a>
        </div>
        <div className="phone-hub-sep" />
        <button type="button" onClick={()=>{setOpen(false);phone.showRanges();}}><CalendarDays size={18}/><span>Zeitraum und Zeitzone</span></button>
        {tradingButtons && <button type="button" aria-pressed={phone.tradingOpen} onClick={()=>{setOpen(false);phone.toggleTrading();}}>
          <Wallet size={18}/><span>{phone.tradingOpen ? "Chart-Handel ausblenden" : "Chart-Handel einblenden"}</span>
        </button>}
        {phone.openObjects ? <button type="button" onClick={()=>{setOpen(false);phone.openObjects?.();}}><ListTree size={18}/><span>Objektbaum</span></button> : null}
      </> : null}
      <ChartCoverageMenuItem onSelect={() => setOpen(false)} />
      {phone ? (
        <>
          <button type="button" onClick={()=>{setOpen(false);useChartStore.getState().set({compareOpen:true});}}><Plus size={18}/><span>Compare symbol</span></button>
          <button type="button" aria-pressed={replay} onClick={()=>{setOpen(false);useWorkspaceStore.getState().commandReplay(replay?"stop":"start");}}><ChevronsLeft size={18}/><span>{replay?"Stop replay":"Bar Replay"}</span></button>
          <button type="button" onClick={()=>command("settings")}><SlidersHorizontal size={18}/><span>Chart settings</span></button>
          <div className="mobile-controls-component"><IndicatorTemplateMenu/></div>
          <div className="mobile-controls-component"><PatternsButton/></div>
          <div className="mobile-controls-component"><OptionsWallsButton/></div>
          <div className="mobile-controls-component"><AiChartAnalysisButton/></div>
          <div className="mobile-controls-component"><LayoutMenu/></div>
          <div className="mobile-controls-component"><SavedLayoutsMenu/></div>
        </>
      ) : (
        <>
          <button type="button" onClick={()=>{setOpen(false);useChartStore.getState().set({compareOpen:true});}}><Plus size={18}/><span>Compare symbol</span></button>
          <button type="button" aria-pressed={focusMode} onClick={()=>{setOpen(false);useWorkspaceStore.getState().toggleFocusMode();}}><Focus size={18}/><span>{focusMode ? "Focus Mode beenden" : "Focus Mode"}</span></button>
          {tablet ? <div className="mobile-controls-component"><SavedLayoutsMenu/></div> : (
            <>
              <button type="button" className="compact-only-overflow" onClick={()=>command("settings")}><SlidersHorizontal size={18}/><span>Chart settings</span></button>
              <div className="mobile-controls-component compact-only-overflow"><LayoutMenu/></div>
              <div className="mobile-controls-component compact-only-overflow"><SavedLayoutsMenu/></div>
            </>
          )}
        </>
      )}
      <button type="button" onClick={()=>command("undo")}><Undo2 size={18}/><span>Undo drawing</span></button>
      <button type="button" onClick={()=>command("redo")}><Redo2 size={18}/><span>Redo drawing</span></button>
      {!phone && !tablet ? <button type="button" className="compact-only-overflow" onClick={()=>{setOpen(false);toggleSidebar();}}><PanelRight size={18}/><span>Toggle sidebar</span></button> : null}
      <button type="button" onClick={()=>{setOpen(false);useChartStore.getState().set({chartExportOpen:true});}}><Download size={18}/><span>Chartdaten exportieren (CSV / JSON)</span></button>
      <button type="button" onClick={()=>command("snapshot")}><Camera size={18}/><span>Take a snapshot</span></button>
      <button type="button" onClick={()=>{setOpen(false);void(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>useChartStore.getState().toast("Full screen unavailable","Use your browser full screen shortcut."));}}><Maximize size={18}/><span>Full screen</span></button>
    </div>:null}
  </div>;
}
