// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TOOLBAR_NOTICE_STORAGE_KEY,
  ToolbarNotice,
} from "@/components/ToolbarNotice";
import {
  readToolbarNotice,
  type ToolbarNoticeConfig,
} from "@/lib/server/toolbarNotice";

const SAMPLE_NOTICE: ToolbarNoticeConfig = {
  url: "https://example.com/offer",
  tag: "Anzeige",
  lead: "Beispiel-Frage?",
  detail: "0 € Gebühr ·",
  highlight: "50 € Aktion",
  suffix: "· Beispiel",
  title: "Beispiel-Hinweis",
  cooldownHours: 48,
};

describe("ToolbarNotice", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("returns null from readToolbarNotice when env variable is absent or invalid", () => {
    expect(readToolbarNotice({})).toBeNull();
    expect(
      readToolbarNotice({ AFFENTRADER_TOOLBAR_NOTICE_JSON: "not-json" }),
    ).toBeNull();
    expect(
      readToolbarNotice({
        AFFENTRADER_TOOLBAR_NOTICE_JSON: JSON.stringify({
          url: "http://insecure.example.com",
          highlight: "Test",
        }),
      }),
    ).toBeNull();
  });

  it("parses valid AFFENTRADER_TOOLBAR_NOTICE_JSON cleanly (raw JSON and base64)", () => {
    const parsed = readToolbarNotice({
      AFFENTRADER_TOOLBAR_NOTICE_JSON: JSON.stringify(SAMPLE_NOTICE),
    });
    expect(parsed).toEqual(SAMPLE_NOTICE);

    const encoded = Buffer.from(JSON.stringify(SAMPLE_NOTICE), "utf8").toString(
      "base64",
    );
    expect(
      readToolbarNotice({ AFFENTRADER_TOOLBAR_NOTICE_JSON: encoded }),
    ).toEqual(SAMPLE_NOTICE);

    const styled = readToolbarNotice({
      AFFENTRADER_TOOLBAR_NOTICE_JSON: JSON.stringify({
        ...SAMPLE_NOTICE,
        accent: "lime",
        icon: "feather",
      }),
    });
    expect(styled).toEqual({ ...SAMPLE_NOTICE, accent: "lime", icon: "feather" });

    const coffee = readToolbarNotice({
      AFFENTRADER_TOOLBAR_NOTICE_JSON: JSON.stringify({
        ...SAMPLE_NOTICE,
        tag: "Support",
        accent: "coffee",
        icon: "coffee",
        secondaryUrl: "https://www.paypal.com/ncp/payment/LG9F4X575FJPS",
        secondaryLabel: "PayPal",
      }),
    });
    expect(coffee).toEqual({
      ...SAMPLE_NOTICE,
      tag: "Support",
      accent: "coffee",
      icon: "coffee",
      secondaryUrl: "https://www.paypal.com/ncp/payment/LG9F4X575FJPS",
      secondaryLabel: "PayPal",
    });
  });

  it("renders unified Buy me a coffee and PayPal buttons inside one compact footer row", async () => {
    render(
      <ToolbarNotice
        notice={{
          url: "https://buymeacoffee.com/tackel",
          secondaryUrl: "https://www.paypal.com/ncp/payment/LG9F4X575FJPS",
          secondaryLabel: "PayPal",
          tag: "Support",
          lead: "Servus Affen",
          detail: "Solo-Dev Support",
          highlight: "Coffee",
          suffix: "",
          title: "Buy me a coffee",
          cooldownHours: 48,
          accent: "coffee",
          icon: "coffee",
        }}
      />,
    );

    const links = await screen.findAllByRole("link");
    expect(links.some((a) => a.getAttribute("href") === "https://buymeacoffee.com/tackel")).toBe(true);
    expect(links.some((a) => a.getAttribute("href") === "https://www.paypal.com/ncp/payment/LG9F4X575FJPS")).toBe(true);
  });

  it("renders nothing when no notice config is provided", () => {
    render(<ToolbarNotice notice={null} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders configured notice and respects 48h dismiss cooldown", async () => {
    render(<ToolbarNotice notice={SAMPLE_NOTICE} />);

    const link = await screen.findByRole("link");
    expect(link.getAttribute("href")).toBe(SAMPLE_NOTICE.url);
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("sponsored");

    const closeBtn = screen.getByRole("button", {
      name: /48 Stunden ausblenden/i,
    });
    fireEvent.click(closeBtn);
    expect(screen.queryByRole("link")).toBeNull();

    cleanup();

    const cooldownMs = 48 * 60 * 60 * 1000;
    window.localStorage.setItem(
      TOOLBAR_NOTICE_STORAGE_KEY,
      String(Date.now() - (cooldownMs - 60 * 60 * 1000)),
    );
    render(<ToolbarNotice notice={SAMPLE_NOTICE} />);
    expect(screen.queryByRole("link")).toBeNull();

    cleanup();

    window.localStorage.setItem(
      TOOLBAR_NOTICE_STORAGE_KEY,
      String(Date.now() - (cooldownMs + 60 * 60 * 1000)),
    );
    render(<ToolbarNotice notice={SAMPLE_NOTICE} />);
    expect(await screen.findByRole("link")).not.toBeNull();
  });
});
