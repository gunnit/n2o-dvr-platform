"use client";

import { AlertTriangle } from "lucide-react";

import { Callout } from "@/components/ui/callout";

export interface IncendioVvfBannerProps {
  /**
   * Whether to render the banner. The parent decides based on the max band
   * across all areas (visible iff at least one area is "Alto").
   */
  visible: boolean;
}

/**
 * Red alert shown at the top of the page when ANY area is classified Alto —
 * per US-3.12 the field operator must be made aware that a deeper VV.F.
 * assessment and SCIA obligations per DPR 151/2011 may apply. Icon via
 * Lucide (no emoji in UI).
 *
 * In flow, not sticky: pinned at `top-0` it slid under the app header, and on
 * a phone the pinned blocks took more than half the viewport (UI/UX audit
 * 2026-09-07, F1). While scrolling, the red "Alto" chip on the row of the
 * area being scored carries the signal: that row stays in view from `lg`.
 */
export function IncendioVvfBanner({ visible }: IncendioVvfBannerProps) {
  if (!visible) return null;
  return (
    <Callout
      tone="danger"
      role="alert"
      icon={<AlertTriangle className="h-4 w-4" strokeWidth={1.9} />}
      title="Richiesta valutazione approfondita VV.F."
    >
      Rischio Alto rilevato in almeno un&apos;area. Attivare un professionista
      antincendio (ex L. 818/1984) e verificare gli obblighi SCIA ai sensi del
      DPR 151/2011.
    </Callout>
  );
}
