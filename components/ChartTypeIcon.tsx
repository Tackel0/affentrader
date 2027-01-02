import type { ChartType } from "@/types/trading";

/**
 * Crisp 20×20 vector icons for every supported chart/candle style,
 * styled with `currentColor` so they adapt automatically to light, dark, and active states.
 */
export function ChartTypeIcon({
  type,
  size = 18,
  className = "chart-type-icon",
}: {
  type: ChartType;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {renderGlyph(type)}
    </svg>
  );
}

function renderGlyph(type: ChartType) {
  switch (type) {
    case "candles":
      return (
        <>
          <path d="M6.5 3.5v2.5M6.5 13v3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="4.5" y="6" width="4" height="7" rx="0.8" fill="currentColor" />
          <path d="M13.5 2.5v2.5M13.5 11.5v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="11.5" y="5" width="4" height="6.5" rx="0.8" fill="currentColor" />
        </>
      );

    case "hollow":
      return (
        <>
          <path d="M6.5 3.5v2.5M6.5 13.5v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="4.6" y="6.2" width="3.8" height="7" rx="0.7" stroke="currentColor" strokeWidth="1.4" />
          <path d="M13.5 2.5v2.5M13.5 11.8v4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="11.6" y="5.2" width="3.8" height="6.4" rx="0.7" stroke="currentColor" strokeWidth="1.4" />
        </>
      );

    case "bars":
      return (
        <>
          <path
            d="M6.5 4v12M3.8 11.5H6.5M6.5 7.5h2.7M13.5 3v12M10.8 9.5h2.7M13.5 6h2.7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "highlow":
      return (
        <>
          <path
            d="M5 7v8M10 4v9.5M15 6v8.5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </>
      );

    case "volumecandles":
      return (
        <>
          <path d="M5.5 4.5v2.5M5.5 13.5v2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="4" y="7" width="3" height="6.5" rx="0.7" fill="currentColor" />
          <path d="M13 3v2.5M13 12.5v3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="9.8" y="5.5" width="6.4" height="7" rx="0.9" fill="currentColor" />
        </>
      );

    case "line":
      return (
        <path
          d="M2.5 14L7 9.5l3.5 2.5L17.5 5.5"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );

    case "linemarkers":
      return (
        <>
          <path
            d="M3.8 13.5L7.6 9.8l3.2 2.2 5.4-5.7"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="3.8" cy="13.5" r="2.1" fill="var(--surface, #131722)" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="8" cy="9.6" r="2.1" fill="var(--surface, #131722)" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="11.2" cy="12" r="2.1" fill="var(--surface, #131722)" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="16.2" cy="6.2" r="2.1" fill="var(--surface, #131722)" stroke="currentColor" strokeWidth="1.4" />
        </>
      );

    case "stepline":
      return (
        <path
          d="M2.5 14.5h4.5v-4.5h5v-4.5h5.5"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );

    case "area":
      return (
        <>
          <path
            d="M2.5 14L7 9.5l3.5 2.2L17.5 5.5V16H2.5v-2z"
            fill="currentColor"
            fillOpacity="0.22"
          />
          <path
            d="M2.5 14L7 9.5l3.5 2.2L17.5 5.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "hlcarea":
      return (
        <>
          <path
            d="M2.5 9.5L7.5 6l4 2.5L17.5 4.5v6.5l-6 3.5-4-2-5 3.5V9.5z"
            fill="currentColor"
            fillOpacity="0.2"
          />
          <path
            d="M2.5 9.5L7.5 6l4 2.5L17.5 4.5M2.5 12.8L7.5 9.2l4 2.3L17.5 7.8M2.5 16L7.5 12.5l4 2L17.5 11"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "baseline":
      return (
        <>
          <path d="M2.5 11h15" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="2 2" />
          <path d="M6.8 11L11.2 5.8 14.5 9 17.5 6.8V11H6.8z" fill="currentColor" fillOpacity="0.22" />
          <path
            d="M2.5 15L6.8 11 11.2 5.8 14.5 9 17.5 6.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "columns":
      return (
        <>
          <rect x="3" y="11" width="2.5" height="5.5" rx="0.6" fill="currentColor" />
          <rect x="7" y="8" width="2.5" height="8.5" rx="0.6" fill="currentColor" />
          <rect x="11" y="9.8" width="2.5" height="6.7" rx="0.6" fill="currentColor" />
          <rect x="15" y="4.5" width="2.5" height="12" rx="0.6" fill="currentColor" />
        </>
      );

    case "heikinashi":
      return (
        <>
          <path d="M5 10.5v2M10 7.5v2M15 4v2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="3.5" y="12" width="3" height="4" rx="0.6" fill="currentColor" />
          <rect x="8.5" y="9" width="3" height="5.5" rx="0.6" fill="currentColor" />
          <rect x="13.5" y="6" width="3" height="6" rx="0.6" fill="currentColor" />
        </>
      );

    case "renko":
      return (
        <>
          <rect x="3" y="12.5" width="4" height="4" rx="0.6" fill="currentColor" />
          <rect x="7.5" y="8.5" width="4" height="4" rx="0.6" stroke="currentColor" strokeWidth="1.4" />
          <rect x="12" y="4.5" width="4.5" height="4" rx="0.6" fill="currentColor" />
        </>
      );

    case "linebreak":
      return (
        <>
          <rect x="3" y="10.5" width="3.2" height="5.5" rx="0.6" fill="currentColor" />
          <rect x="7.4" y="6.5" width="3.2" height="6.5" rx="0.6" fill="currentColor" />
          <rect x="11.8" y="4" width="3.2" height="5" rx="0.6" stroke="currentColor" strokeWidth="1.4" />
          <rect x="15.8" y="8.5" width="2.2" height="5" rx="0.5" fill="currentColor" fillOpacity="0.7" />
        </>
      );

    case "kagi":
      return (
        <>
          <path
            d="M3.5 15.5V9.5h4.5v5h3.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11.5 14.5V4.5h4.5v7.5"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case "pointfigure":
      return (
        <>
          <path
            d="M4 5l3.5 3.5M7.5 5L4 8.5M4 10l3.5 3.5M7.5 10L4 13.5"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
          <circle cx="13.8" cy="8.2" r="2.2" stroke="currentColor" strokeWidth="1.45" />
          <circle cx="13.8" cy="13.8" r="2.2" stroke="currentColor" strokeWidth="1.45" />
        </>
      );

    case "range":
      return (
        <>
          <path
            d="M5 10v6M3.5 14.5H5M5 11.5h1.5M10 6.5v6M8.5 11H10M10 8h1.5M15 4v6M13.5 8.5H15M15 5.5h1.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </>
      );

    case "footprint":
      return (
        <>
          <path d="M5.2 3.5v13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="3.8" y="6" width="2.8" height="8" rx="0.6" fill="currentColor" />
          <rect x="8.2" y="5" width="7.8" height="2.4" rx="0.6" fill="currentColor" fillOpacity="0.45" />
          <rect x="8.2" y="8.8" width="9" height="2.4" rx="0.6" fill="currentColor" />
          <rect x="8.2" y="12.6" width="5.8" height="2.4" rx="0.6" fill="currentColor" fillOpacity="0.65" />
        </>
      );

    case "tpo":
      return (
        <>
          <rect x="3.5" y="4" width="4.5" height="2.2" rx="0.5" fill="currentColor" fillOpacity="0.55" />
          <rect x="3.5" y="7.2" width="10" height="2.2" rx="0.5" fill="currentColor" fillOpacity="0.8" />
          <rect x="3.5" y="10.4" width="13" height="2.2" rx="0.5" fill="currentColor" />
          <rect x="3.5" y="13.6" width="7.5" height="2.2" rx="0.5" fill="currentColor" fillOpacity="0.65" />
        </>
      );
  }
}
