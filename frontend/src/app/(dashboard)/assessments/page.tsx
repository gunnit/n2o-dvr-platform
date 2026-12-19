"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Baby,
  Brain,
  Building2,
  Construction,
  FlaskConical,
  Flame,
  Handshake,
  Lock,
  Microscope,
  Monitor,
  Package,
  ShieldAlert,
  Stethoscope,
  Thermometer,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { Label } from "@/components/ui/label";
import type { Azienda } from "@/types";
import { apiCall } from "@/lib/api-client";
import { Monogram, type AccentKey } from "@/components/cards/Monogram";
import { PROTOCOLLO_SANITARIO_ENABLED } from "@/lib/features";
import { cn } from "@/lib/utils";
import { useEntitlementsContext } from "@/components/billing/entitlements-provider";
import { isDocTypeGated } from "@/hooks/use-entitlements";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { ClientsTable } from "@/components/aziende/clients-table";
import { SelectedClientBar } from "@/components/aziende/selected-client-bar";
import { useAziendaSelection } from "@/hooks/use-azienda-selection";
import { EmptyStateCard } from "@/components/ui/empty-state";
import { LoadError } from "@/components/ui/load-error";
import { listPhase } from "@/lib/list-phase";

type AssessmentType = {
  slug: string;
  /**
   * The `tipo_documento` values this assessment feeds. A plan that grants none
   * of them cannot produce anything from this screen, so the card renders
   * locked — the channel guardrail (INV-9) made visible instead of discovered
   * as a 402 at the end of an hour's data entry.
   *
   * A list, not a single key: "Microclima" produces both the moderate and the
   * severe-heat allegato, and holding either is enough to make the work useful.
   */
  docTypes: string[];
  title: string;
  metodo: string;
  description: string;
  icon: LucideIcon;
  accent: AccentKey;
};

const allAssessmentTypes: AssessmentType[] = [
  {
    slug: "risk",
    docTypes: ["dvr_master"],
    title: "Valutazione Rischi",
    metodo: "D.Lgs. 81/2008 · Formula I = 2D + P",
    description:
      "Catalogo pericoli per ambiente · scoring P/D · livello accettabile→gravissimo.",
    icon: ShieldAlert,
    accent: "rose",
  },
  {
    slug: "mmc",
    docTypes: ["allegato_mmc"],
    title: "Movimentazione Manuale dei Carichi",
    metodo: "NIOSH · UNI EN ISO 11228",
    description: "Indice di sollevamento, PLR, fattori correttivi.",
    icon: Package,
    accent: "amber",
  },
  {
    slug: "vdt",
    docTypes: ["allegato_vdt"],
    title: "Videoterminali",
    metodo: "D.Lgs. 81/2008 · Titolo VII",
    description: "Esposizione ≥ 20h/settimana, postura, illuminotecnica.",
    icon: Monitor,
    accent: "sky",
  },
  {
    slug: "stress",
    docTypes: ["allegato_stress"],
    title: "Stress Lavoro-Correlato",
    metodo: "Metodo INAIL",
    description: "Check-list 76 indicatori · analisi preliminare e approfondita.",
    icon: Brain,
    accent: "slate",
  },
  {
    slug: "incendio",
    docTypes: ["allegato_incendio"],
    title: "Rischio Incendio",
    metodo: "D.M. 03/09/2021",
    description: "Scoring INF + SI + PI · classificazione livello basso/medio/alto.",
    icon: Flame,
    accent: "rose",
  },
  {
    slug: "microclima",
    docTypes: ["allegato_microclima", "allegato_microclima_severo"],
    title: "Microclima",
    metodo: "UNI EN ISO 7730 / 7933",
    description: "PMV/PPD per ambienti moderati; PHS per ambienti caldo-severi.",
    icon: Thermometer,
    accent: "emerald",
  },
  {
    slug: "biologico",
    docTypes: ["allegato_biologico_alimentare", "allegato_biologico_asilo", "allegato_biologico_dentisti"],
    title: "Rischio Biologico",
    metodo: "D.Lgs. 81/2008 · Titolo X",
    description: "Agenti biologici · alimentare, asilo, odontoiatrico.",
    icon: Microscope,
    accent: "navy",
  },
  {
    // N2O's chemical-risk annex (WeTransfer of 2026-12-15).
    slug: "rischio-chimico",
    docTypes: ["allegato_rischio_chimico"],
    title: "Rischio Chimico",
    metodo: "Titolo IX Capo I · MoVaRisCh",
    description: "Una scheda per prodotto · Rinal, Rcute, Rcum · livello salute e sicurezza.",
    icon: FlaskConical,
    accent: "amber",
  },
  {
    slug: "gestanti",
    docTypes: ["allegato_gestanti"],
    title: "Gestanti, Puerpere, Allattamento",
    metodo: "D.Lgs. 151/2001",
    description: "Valutazione per lavoratrici madri · mansioni compatibili.",
    icon: Baby,
    accent: "rose",
  },
  {
    // Feeds DVR §4.3 (sorveglianza sanitaria), hence the dvr_master gate.
    slug: "protocollo-sanitario",
    docTypes: ["dvr_master"],
    title: "Protocollo Sanitario",
    metodo: "Art. 41 D.Lgs. 81/2008 · D.M. 9/4/2008",
    description:
      "Accertamenti e periodicità per mansione · malattie professionali correlate · compilabile con AI.",
    icon: Stethoscope,
    accent: "sky",
  },
  {
    slug: "pos",
    docTypes: ["pos"],
    title: "Piano Operativo di Sicurezza",
    metodo: "Cantieri temporanei o mobili",
    description: "POS per imprese esecutrici in cantiere.",
    icon: Construction,
    accent: "amber",
  },
  {
    slug: "duvri",
    docTypes: ["duvri"],
    title: "DUVRI",
    metodo: "Art. 26 D.Lgs. 81/2008",
    description: "Rischi da interferenza in appalti · oneri della sicurezza.",
    icon: Handshake,
    accent: "navy",
  },
  {
    slug: "pee",
    docTypes: ["pee_azienda", "pee_comune"],
    title: "Piano di Emergenza ed Evacuazione",
    metodo: "D.M. 02/09/2021",
    description: "Procedure evacuazione, squadre, planimetrie.",
    icon: AlertTriangle,
    accent: "rose",
  },
  {
    slug: "haccp",
    docTypes: ["haccp", "haccp_forms"],
    title: "HACCP — Sicurezza alimentare",
    metodo: "Reg. CE 852/2004",
    description: "CCP, schede auto-controllo, manuale aziendale.",
    icon: Utensils,
    accent: "emerald",
  },
];

// Modules switched off on purpose stay out of the hub (lib/features.ts).
const assessmentTypes = allAssessmentTypes.filter(
  (t) => t.slug !== "protocollo-sanitario" || PROTOCOLLO_SANITARIO_ENABLED,
);

/**
 * The selected client lives in `?azienda=`; `useSearchParams` needs a Suspense
 * boundary above it or `next build` fails.
 */
export default function AssessmentsIndexPage() {
  return (
    <Suspense fallback={null}>
      <AssessmentsIndex />
    </Suspense>
  );
}

function AssessmentsIndex() {
  // What the *organization* bought. The other visibility axis — what this
  // *person* may do — is `usePermissions`, and the sidebar already hides this
  // whole section from a role without ASSESSMENTS_WRITE.
  const { entitlements } = useEntitlementsContext();
  const [aziende, setAziende] = useState<Azienda[]>([]);
  const [selectedAziendaId, setSelectedAziendaId] = useAziendaSelection(aziende);
  const [loadingAziende, setLoadingAziende] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  useEffect(() => {
    apiCall<Azienda[]>("/api/v1/aziende")
      .then((rows) => {
        setAziende(rows);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoadingAziende(false));
  }, [attempt]);
  const retry = () => {
    setLoadingAziende(true);
    setAttempt((n) => n + 1);
  };
  const phase = listPhase({ loading: loadingAziende, failed, count: aziende.length });

  const selectedAzienda = aziende.find((a) => a.id === selectedAziendaId);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assessmentTypes;
    return assessmentTypes.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.metodo.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="type-h1">Valutazioni</h1>
        <p className="type-body mt-2">
          Seleziona un&apos;azienda e apri la valutazione specifica. Ogni valutazione
          segue un metodo normato e produce documenti allegati al DVR.
        </p>
      </div>

      {phase === "loading" ? (
        <p className="type-body">Caricamento aziende…</p>
      ) : phase === "error" ? (
        <LoadError what="l'elenco delle aziende" onRetry={retry} />
      ) : phase === "empty" ? (
        <EmptyStateCard
          icon={Building2}
          title="Nessuna azienda registrata"
          body="Le valutazioni si aprono sempre su un cliente. Registrane uno per iniziare."
          action={
            <Link
              href="/aziende/new"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              Aggiungi azienda
            </Link>
          }
        />
      ) : !selectedAzienda ? (
        // No dropdown: the client is picked from the same table as on Aziende,
        // with its search, status chips and sorting.
        <section aria-labelledby="scegli-azienda" className="space-y-3">
          <h2 id="scegli-azienda" className="type-h2">
            Scegli l&apos;azienda
          </h2>
          <ClientsTable
            clients={aziende}
            onSelect={(a) => setSelectedAziendaId(a.id)}
            actionLabel={() => "Apri valutazioni"}
            label="Scegli l'azienda"
          />
        </section>
      ) : (
        <div className="space-y-4">
          <SelectedClientBar
            client={selectedAzienda}
            onChange={
              aziende.length > 1 ? () => setSelectedAziendaId("") : undefined
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="w-full max-w-sm">
              <Label htmlFor="assessment-search" className="sr-only">
                Cerca valutazione
              </Label>
              <Input
                id="assessment-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cerca valutazione: MMC, VDT, stress, incendio…"
              />
            </div>
            <span className="tnum text-13 text-muted-foreground">
              {filtered.length} valutazion{filtered.length === 1 ? "e" : "i"}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((t) => {
              const Icon = t.icon;
              // Locked when the plan grants none of the documents this
              // assessment produces. `isDocTypeGated` is deliberately
              // conservative — it answers false whenever we cannot be sure, so
              // a flaky entitlements fetch shows an open card rather than a
              // padlock on work the tenant is entitled to.
              const locked = t.docTypes.every((d) => isDocTypeGated(entitlements, d));
              // A locked card must not be a link: the whole point is that the
              // route behind it would end in a 402. The "Non incluso nel piano"
              // link to /billing at the bottom is the one affordance it keeps.
              const cardClass = cn(
                "group relative flex flex-col gap-3 rounded-md border border-border bg-white p-[18px] transition-colors",
                locked
                  ? "bg-muted/50 opacity-75"
                  : "hover:border-primary/40 hover:bg-muted/50"
              );
              const body = (
                <>
                  <div className="flex items-start gap-3">
                    <Monogram accent={t.accent}>
                      <Icon className="h-5 w-5" strokeWidth={1.75} />
                    </Monogram>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-heading text-base font-semibold leading-[1.25] tracking-[-0.005em] text-foreground">
                        {t.title}
                      </h3>
                      <p className="mt-1 text-13 font-medium text-muted-foreground">
                        {t.metodo}
                      </p>
                    </div>
                  </div>

                  <p className="text-13 leading-[1.45] text-muted-foreground">
                    {t.description}
                  </p>

                  <div className="mt-auto flex items-center justify-between border-t border-surface-high pt-3">
                    <span className="font-mono text-13 text-muted-foreground">
                      /{t.slug}
                    </span>
                    {locked ? (
                      <Link
                        href="/billing"
                        className="inline-flex items-center gap-1 text-13 font-semibold text-muted-foreground hover:text-primary"
                      >
                        <Lock className="h-3 w-3" strokeWidth={2.25} />
                        Non incluso nel piano
                      </Link>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-13 font-semibold text-primary transition-transform group-hover:translate-x-0.5">
                        Apri
                        <ArrowRight className="h-3 w-3" strokeWidth={2.25} />
                      </span>
                    )}
                  </div>
                </>
              );

              return locked ? (
                <div key={t.slug} className={cardClass}>
                  {body}
                </div>
              ) : (
                <Link
                  key={t.slug}
                  href={`/assessments/${t.slug}/${selectedAziendaId}`}
                  className={cardClass}
                >
                  {body}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
