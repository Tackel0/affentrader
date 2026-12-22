"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  Flame,
  Gauge,
  Globe2,
  HelpCircle,
  Home,
  LayoutGrid,
  MessagesSquare,
  Newspaper,
  Radar,
  Scale,
  Search,
  Sigma,
  TrendingUp,
  Users,
} from "lucide-react";
import type { TerminalView } from "@/lib/terminal/commands";
import {
  TERMINAL_MODULE_GROUPS,
  TERMINAL_MODULES,
  type TerminalLayoutMode,
} from "@/lib/terminal/workspace";
import { Modal } from "./ui";

type ModuleGroup = (typeof TERMINAL_MODULE_GROUPS)[number];

const CATEGORY_LABELS: Record<ModuleGroup, string> = {
  "Aktien-Research": "Aktien & Optionen",
  Märkte: "Märkte",
  Werkzeuge: "Analyse",
};

const COMPACT_CATEGORY_LABELS: Record<ModuleGroup, string> = {
  "Aktien-Research": "Aktien",
  Märkte: "Märkte",
  Werkzeuge: "Analyse",
};

const COMPACT_GROUP_ORDER: Record<ModuleGroup, readonly TerminalView[]> = {
  "Aktien-Research": ["opps", "optionsflow", "fa", "insiders", "journal"],
  Märkte: ["markets", "fx", "heatmap", "news", "osint"],
  Werkzeuge: ["noise", "compare", "capm", "help", "opps"],
};

const icons: Record<TerminalView, typeof LayoutGrid> = {
  home: Home,
  opps: TrendingUp,
  journal: BookOpen,
  optionsflow: Activity,
  insiders: Users,
  markets: Globe2,
  fx: ArrowLeftRight,
  social: MessagesSquare,
  noise: Gauge,
  fa: BarChart3,
  scan: LayoutGrid,
  compare: Scale,
  capm: Sigma,
  macro: Calendar,
  news: Newspaper,
  heatmap: Flame,
  osint: Radar,
  help: HelpCircle,
};

const shortLabels: Record<TerminalView, string> = {
  home: "Übersicht",
  opps: "Setups",
  journal: "Journal",
  optionsflow: "Optionen",
  insiders: "Insider",
  markets: "Märkte",
  fx: "FX",
  fa: "Fundamentals",
  scan: "Stock bases",
  compare: "Compare",
  capm: "CAPM",
  macro: "Makro",
  social: "Social",
  noise: "NoiseMeter",
  news: "News",
  heatmap: "Heatmap",
  osint: "OSINT",
  help: "Befehle",
};

function groupForView(view: TerminalView): ModuleGroup {
  return TERMINAL_MODULES.find((m) => m.id === view)?.group ?? "Aktien-Research";
}

function useCompactNav(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 768px), (pointer: coarse)");
    const sync = () => setCompact(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);
  return compact;
}

export function TerminalShortcuts({
  view,
  onSelect,
}: {
  view: TerminalView;
  onSelect: (view: TerminalView) => void;
}) {
  const compact = useCompactNav();
  const [activeGroup, setActiveGroup] = useState<ModuleGroup>(() => groupForView(view));

  useEffect(() => {
    setActiveGroup(groupForView(view));
  }, [view]);

  const visibleIds = useMemo<readonly TerminalView[]>(() => {
    if (compact) {
      const base = [...COMPACT_GROUP_ORDER[activeGroup]];
      if (groupForView(view) === activeGroup && !base.includes(view)) {
        base[base.length - 1] = view;
      }
      return base;
    }
    return TERMINAL_MODULES.filter((m) => m.group === activeGroup).map((m) => m.id);
  }, [activeGroup, compact, view]);

  return (
    <div className="terminal-nav-bar">
      <div className="terminal-category-tabs" role="tablist" aria-label="Terminal-Kategorien">
        <button
          type="button"
          role="tab"
          aria-selected={view === "home"}
          className={`terminal-category-tab terminal-home-tab${view === "home" ? " active" : ""}`}
          onClick={() => onSelect("home")}
        >
          <Home size={12} aria-hidden="true" />
          <span>{compact ? "Start" : "Übersicht"}</span>
        </button>
        {TERMINAL_MODULE_GROUPS.map((group) => {
          const isSelected = view !== "home" && activeGroup === group;
          const hasActiveView = view !== "home" && groupForView(view) === group;
          return (
            <button
              key={group}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`terminal-category-tab${isSelected ? " active" : ""}${hasActiveView ? " has-current" : ""}`}
              onClick={() => setActiveGroup(group)}
            >
              {compact ? COMPACT_CATEGORY_LABELS[group] : CATEGORY_LABELS[group]}
            </button>
          );
        })}
      </div>
      <nav className="panel-tabs terminal-shortcuts" aria-label="Terminal-Schnellnavigation">
        {visibleIds.map((id) => {
          const Icon = icons[id] ?? LayoutGrid;
          const item = TERMINAL_MODULES.find((module) => module.id === id)!;
          return (
            <button
              type="button"
              key={id}
              className={view === id ? "active" : ""}
              data-terminal-view={id}
              aria-current={view === id ? "page" : undefined}
              title={item.label}
              onClick={() => onSelect(id)}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{shortLabels[id]}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

const layouts = [
  { id: "single", label: "1 Fenster" },
  { id: "split-2", label: "2 Fenster" },
  { id: "split-3", label: "3 Fenster" },
] as const;

export function TerminalModulePicker({ view, layout, onSelect, onLayout, onClose }: {
  view: TerminalView;
  layout: TerminalLayoutMode;
  onSelect: (view: TerminalView) => void;
  onLayout: (layout: TerminalLayoutMode) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase("de-DE");
  const items = TERMINAL_MODULES.filter(item => `${item.label} ${shortLabels[item.id]} ${item.command} ${item.group}`.toLocaleLowerCase("de-DE").includes(term));
  const touch = window.matchMedia?.("(pointer: coarse)")?.matches;
  return createPortal(<Modal title="Terminal-Module" className="terminal-module-picker" onClose={onClose}
    initialFocusSelector={touch ? undefined : ".terminal-module-search input"}>
    <form className="terminal-module-search" onSubmit={event => {
      event.preventDefault();
      if (term && items[0]) onSelect(items[0].id);
    }}>
      <Search size={17} aria-hidden="true" />
      <input type="search" aria-label="Module suchen" placeholder="Modulname oder Befehl" value={query}
        onChange={event => setQuery(event.target.value)} autoComplete="off" />
    </form>
    <div className="terminal-module-groups">
      {TERMINAL_MODULE_GROUPS.map(group => {
        const groupItems = items.filter(item => item.group === group);
        if (!groupItems.length) return null;
        return <section key={group} aria-label={group}>
          <h3>{group}</h3>
          {groupItems.map(item => <button key={item.id} type="button" data-module-view={item.id}
            aria-current={item.id === view ? "page" : undefined} onClick={() => onSelect(item.id)}>
            <span>{item.label}</span><kbd>{item.command}</kbd>
            {item.id === view && <Check size={15} aria-hidden="true" />}
          </button>)}
        </section>;
      })}
      {!items.length && <p role="status" className="form-help">Kein Modul gefunden.</p>}
    </div>
    {!term && <div className="terminal-picker-layout" role="group" aria-label="Fensteraufteilung">
      {layouts.map(item => <button key={item.id} className="button small" type="button"
        aria-pressed={layout === item.id} onClick={() => onLayout(item.id)}>{item.label}</button>)}
    </div>}
  </Modal>, document.body);
}
