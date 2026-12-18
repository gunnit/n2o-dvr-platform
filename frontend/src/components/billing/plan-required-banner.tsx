"use client";

/**
 * The one place the app says "your subscription needs attention" (MB-5).
 *
 * Deliberately narrow: it speaks only about the *subscription*, never about
 * what is blocked. While `enforced` is false the backend still allows every
 * operation, so a banner claiming otherwise would be a lie — hence the wording
 * below is about activating a plan, not about losing access.
 *
 * Where it shows and how long a dismissal lasts is decided in
 * `lib/plan-banner.ts`: the "no plan yet" prompt lives on the dashboard and
 * stays away for a week once closed (the sidebar's plan card already says it
 * on every page); a payment problem shows on every page and a dismissal lasts
 * for the browser session.
 */

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

import { Callout } from "@/components/ui/callout";
import { useEntitlementsContext } from "@/components/billing/entitlements-provider";
import {
  isPlanBannerSnoozed,
  isPlanBannerVisible,
  planBannerKind,
  type PlanBannerKind,
} from "@/lib/plan-banner";

/** Payment-problem dismissal: this browser session only. */
const SESSION_KEY = "n2o.plan-banner.dismissed";
/** "No plan" dismissal: epoch ms of the click, honoured for a week. */
const SNOOZE_KEY = "n2o.plan-banner.snoozed-at";

// Web storage is an external store, so it is read through
// `useSyncExternalStore` rather than copied into state inside an effect: the
// `storage` event never fires in the tab that wrote the value, so the dismissal
// has to notify its own subscribers.
const listeners = new Set<() => void>();

function subscribe(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

/**
 * Two flags packed into one primitive so the snapshot is stable between
 * renders: "<session dismissed><snoozed>", each "1" or "0".
 */
function readDismissal(): string {
  let session = false;
  let snoozed = false;
  try {
    session = window.sessionStorage.getItem(SESSION_KEY) === "1";
  } catch {
    // Private mode / storage disabled: the banner simply never sticks.
  }
  try {
    const raw = window.localStorage.getItem(SNOOZE_KEY);
    snoozed = raw !== null && isPlanBannerSnoozed(Number(raw), Date.now());
  } catch {
    /* same as above */
  }
  return `${session ? 1 : 0}${snoozed ? 1 : 0}`;
}

/** On the server we assume "dismissed" so the banner never flashes in and out. */
function readDismissalOnServer(): string {
  return "11";
}

function dismiss(kind: PlanBannerKind): void {
  try {
    if (kind === "no_plan") {
      window.localStorage.setItem(SNOOZE_KEY, String(Date.now()));
    } else {
      window.sessionStorage.setItem(SESSION_KEY, "1");
    }
  } catch {
    /* nothing to persist to: the banner comes back on the next page load */
  }
  for (const listener of listeners) listener();
}

export function PlanRequiredBanner() {
  const { entitlements, loading } = useEntitlementsContext();
  const pathname = usePathname();
  const dismissal = useSyncExternalStore(subscribe, readDismissal, readDismissalOnServer);

  if (loading || !entitlements) return null;

  const { enforced } = entitlements;
  const kind = planBannerKind(entitlements);
  if (
    !kind ||
    !isPlanBannerVisible({
      kind,
      pathname,
      sessionDismissed: dismissal[0] === "1",
      snoozed: dismissal[1] === "1",
    })
  ) {
    return null;
  }

  const variant =
    kind === "canceled"
      ? ({
          tone: "bad",
          title: "Abbonamento non attivo",
          body: "Puoi consultare e scaricare i documenti esistenti.",
          cta: "Rinnova",
        } as const)
      : kind === "past_due"
        ? ({
            tone: "warn",
            title: "Pagamento in sospeso",
            body:
              "Un pagamento non è andato a buon fine. PayPal riproverà nei prossimi giorni: nel frattempo mantieni l'accesso completo.",
            cta: "Vedi i dettagli",
          } as const)
        : ({
            tone: "warn",
            title: "Non hai ancora un piano attivo",
            // While the backend runs in shadow mode nothing is actually
            // refused, and telling the customer they cannot generate would be
            // a lie they can disprove with one click.
            body: enforced
              ? "Attiva un abbonamento per generare documenti."
              : "Puoi già usare la piattaforma: attiva un abbonamento per mettere in regola la tua posizione.",
            cta: "Vedi i piani",
          } as const);

  return (
    <Callout
      tone={variant.tone === "warn" ? "warn" : "danger"}
      title={`${variant.title}.`}
      dense
      className="mb-6"
      action={
        <>
          <Link
            href="/billing"
            className="inline-flex h-7 items-center rounded-sm border border-current/30 px-2.5 text-[12px] font-semibold transition-colors hover:bg-current/10"
          >
            {variant.cta}
          </Link>
          <button
            type="button"
            onClick={() => dismiss(kind)}
            aria-label="Nascondi avviso"
            className="grid size-7 place-items-center rounded-sm opacity-60 transition-opacity hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      }
    >
      {variant.body}
    </Callout>
  );
}
