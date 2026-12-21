// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  IOS_INSTALL_DISMISS_KEY,
  dismissIosInstall,
  isIosDevice,
  isIosInstallDismissed,
  isIosSafari,
  shouldAutoPromptIosInstall,
} from "@/lib/pwa";
import { IosInstallPrompt } from "@/components/IosInstallPrompt";
import { useChartStore } from "@/stores/useChartStore";

const IPHONE_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1";
const DESKTOP_CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

describe("iPhone / Safari PWA install detection and popup", () => {
  const originalUa = navigator.userAgent;

  beforeEach(() => {
    localStorage.clear();
    useChartStore.setState({ pwaInstallOpen: false });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    Object.defineProperty(navigator, "userAgent", { value: originalUa, configurable: true });
    Object.defineProperty(navigator, "standalone", { value: undefined, configurable: true });
  });

  it("distinguishes iPhone Safari, iPadOS desktop-class Safari, iOS Chrome, and desktop browsers", () => {
    expect(isIosDevice(IPHONE_SAFARI_UA, 5)).toBe(true);
    expect(isIosSafari(IPHONE_SAFARI_UA, 5)).toBe(true);

    expect(isIosDevice(IPHONE_CHROME_UA, 5)).toBe(true);
    expect(isIosSafari(IPHONE_CHROME_UA, 5)).toBe(false);

    // iPadOS desktop-class Safari reports Macintosh + multi-touch
    expect(isIosDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 5)).toBe(true);
    expect(isIosSafari("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15", 5)).toBe(true);

    expect(isIosDevice(DESKTOP_CHROME_UA, 0)).toBe(false);
    expect(isIosSafari(DESKTOP_CHROME_UA, 0)).toBe(false);
  });

  it("persists iOS install dismissal for 14 days and suppresses auto-prompt when standalone", () => {
    const t0 = 1_750_000_000_000;
    expect(isIosInstallDismissed(t0)).toBe(false);
    dismissIosInstall(t0);
    expect(localStorage.getItem(IOS_INSTALL_DISMISS_KEY)).toBe(String(t0));
    expect(isIosInstallDismissed(t0 + 1000)).toBe(true);
    expect(isIosInstallDismissed(t0 + 15 * 24 * 60 * 60 * 1000)).toBe(false);

    Object.defineProperty(navigator, "userAgent", { value: IPHONE_SAFARI_UA, configurable: true });
    localStorage.clear();
    expect(shouldAutoPromptIosInstall()).toBe(true);
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    expect(shouldAutoPromptIosInstall()).toBe(false);
  });

  it("auto-shows the iOS Safari install popup banner on iPhone and opens the 3-step install guide", () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "userAgent", { value: IPHONE_SAFARI_UA, configurable: true });

    render(<IosInstallPrompt />);
    expect(screen.queryByRole("region", { name: "iPhone App installieren" })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.getByRole("region", { name: "iPhone App installieren" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Installieren" }));
    expect(useChartStore.getState().pwaInstallOpen).toBe(true);
    expect(screen.getByText(/1\. Teilen-Symbol tippen/)).toBeTruthy();
    expect(screen.getByText(/2\. „Zum Home-Bildschirm“ wählen/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Später erinnern" }));
    expect(useChartStore.getState().pwaInstallOpen).toBe(false);
    expect(isIosInstallDismissed()).toBe(true);
  });

  it("does not auto-prompt on desktop browsers but opens the guide when triggered via pwaInstallOpen", () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, "userAgent", { value: DESKTOP_CHROME_UA, configurable: true });

    render(<IosInstallPrompt />);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByRole("region", { name: "iPhone App installieren" })).toBeNull();

    act(() => {
      useChartStore.setState({ pwaInstallOpen: true });
    });
    expect(screen.getByText(/iPhone in Safari/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /iPhone-Link kopieren/ })).toBeTruthy();
  });
});
