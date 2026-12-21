"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  canInstall,
  disablePush,
  enablePush,
  isIosDevice,
  isIosSafari,
  isStandalonePwa,
  onInstallAvailable,
  promptInstall,
  pushState,
  registerServiceWorker,
  sendTestPush,
  type PushState,
} from "@/lib/pwa";
import { useServerStore } from "@/stores/useServerStore";
import { useChartStore } from "@/stores/useChartStore";

let started = false;

/** Registers the service worker once and exposes install / push controls. */
export function usePwa() {
  const [installable, setInstallable] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  const [iosSafari, setIosSafari] = useState(false);
  const [push, setPush] = useState<PushState>("unsupported");
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  const key = useServerStore((s) => s.key);
  useEffect(() => {
    mountedRef.current = true;
    if (!started) {
      started = true;
      void registerServiceWorker();
      navigator.serviceWorker?.addEventListener("message", (event) => {
        if (event.data?.type === "open-symbol" && typeof event.data.symbol === "string")
          useChartStore.getState().set({ symbol: event.data.symbol });
      });
    }
    setInstallable(canInstall());
    setStandalone(isStandalonePwa());
    setIos(isIosDevice());
    setIosSafari(isIosSafari());
    const off = onInstallAvailable(() => {
      if (mountedRef.current) {
        setInstallable(canInstall());
        setStandalone(isStandalonePwa());
      }
    });
    void pushState()
      .then((next) => {
        if (mountedRef.current) setPush(next);
      })
      .catch(() => {
        if (mountedRef.current) setPush("unsupported");
      });
    return () => {
      mountedRef.current = false;
      off();
    };
  }, []);
  const togglePush = useCallback(async () => {
    const toast = useChartStore.getState().toast;
    if (!key) {
      toast("Connect the alert server first", "Add the server access key in an alert's server settings.", "error");
      return;
    }
    setBusy(true);
    try {
      if (push === "on") {
        await disablePush(key);
        toast("Background notifications off", "This browser will no longer receive pushes.", "info");
      } else {
        await enablePush(key);
        const { sent } = await sendTestPush(key);
        toast("Background notifications on", sent ? "A test notification was sent." : "Registered.", "success");
      }
    } catch (error) {
      toast("Notifications unavailable", error instanceof Error ? error.message : String(error), "error");
    } finally {
      const next = await pushState().catch(() => "unsupported" as PushState);
      if (mountedRef.current) {
        setBusy(false);
        setPush(next);
      }
    }
  }, [key, push]);
  return {
    installable,
    standalone,
    ios,
    iosSafari,
    install: async () => {
      if (await promptInstall()) useChartStore.getState().toast("Installed", "Affentrader can now open like an app.", "success");
    },
    push,
    togglePush,
    busy,
  };
}
