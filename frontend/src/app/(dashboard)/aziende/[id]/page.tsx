"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  Building2,
  MapPin,
  ClipboardList,
  FileText,
  ArrowLeft,
  Users,
  Warehouse,
  Wrench,
  ShieldAlert,
  Pencil,
  Trash2,
  Target,
  MoreHorizontal,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FigureStrip } from "@/components/ui/figure-strip";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import type {
  Azienda,
  Persona,
  Ambiente,
  Attrezzatura,
  DocumentoGenerato,
  ValutazioneRischio,
} from "@/types";
import { apiCall } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { DeleteAziendaDialog } from "@/components/aziende/delete-azienda-dialog";
import { NextStepsPanel } from "@/components/aziende/next-steps-panel";
import { surveyStatusMeta } from "@/lib/ui/status-map";
import { StatusPill } from "@/components/aziende/tabs/_shared";
import PanoramicaTab from "@/components/aziende/tabs/panoramica-tab";
import AmbientiTab from "@/components/aziende/tabs/ambienti-tab";
import PersoneTab from "@/components/aziende/tabs/persone-tab";
import AttrezzatureTab from "@/components/aziende/tabs/attrezzature-tab";
import RischiTab from "@/components/aziende/tabs/rischi-tab";
import DocumentiTab from "@/components/aziende/tabs/documenti-tab";
import MiglioramentoTab from "@/components/aziende/tabs/miglioramento-tab";
import { usePermissions } from "@/hooks/use-permissions";
import { clientHeaderActions } from "@/lib/azienda-actions";
import { clientFigures } from "@/lib/azienda-figures";
import { AZIENDE_CREATE } from "@/lib/permissions";

// Detail-page tab keys — shared between the trigger list and the
// deep-link helpers below. Order mirrors the wizard (M3) minus
// Sostanze and DPI which stay wizard-only for now.
type DetailTabKey =
  | "panoramica"
  | "ambienti"
  | "persone"
  | "attrezzature"
  | "rischi"
  | "miglioramento"
  | "documenti";

const DETAIL_TABS: ReadonlySet<DetailTabKey> = new Set([
  "panoramica",
  "ambienti",
  "persone",
  "attrezzature",
  "rischi",
  "miglioramento",
  "documenti",
]);

function parseTabKey(raw: string | null | undefined): DetailTabKey {
  if (raw && DETAIL_TABS.has(raw as DetailTabKey)) return raw as DetailTabKey;
  return "panoramica";
}

export default function AziendaDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = params.id as string;
  // Editing the anagrafica and dropping the client are portfolio decisions
  // (AZIENDE_CREATE / AZIENDE_DELETE), not survey work.
  const { can } = usePermissions();
  const isAdmin = can(AZIENDE_CREATE);

  const [azienda, setAzienda] = useState<Azienda | null>(null);
  const [persone, setPersone] = useState<Persona[]>([]);
  const [ambienti, setAmbienti] = useState<Ambiente[]>([]);
  const [attrezzature, setAttrezzature] = useState<Attrezzatura[]>([]);
  const [rischi, setRischi] = useState<ValutazioneRischio[]>([]);
  const [documenti, setDocumenti] = useState<DocumentoGenerato[]>([]);
  // Count is fetched alongside the rest so the NextStepsPanel "Piano di
  // Miglioramento" card knows whether to surface as todo or done. Null =
  // not loaded yet; the panel skips the card in that case rather than
  // showing a misleading "todo" before the data lands.
  const [miglioramentoCount, setMiglioramentoCount] = useState<number | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [generatingDocs, setGeneratingDocs] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // M5 — read tab from `?tab=` so deep links and the back button work,
  // and write back via router.replace on user switch.
  const [activeTab, setActiveTab] = useState<DetailTabKey>(() =>
    parseTabKey(searchParams?.get("tab")),
  );

  // Resync if the URL changes externally (e.g. browser back).
  useEffect(() => {
    const next = parseTabKey(searchParams?.get("tab"));
    setActiveTab((prev) => (prev === next ? prev : next));
  }, [searchParams]);

  const handleTabChange = useCallback(
    (value: string) => {
      const next = parseTabKey(value);
      setActiveTab(next);
      const sp = new URLSearchParams(searchParams?.toString() ?? "");
      if (next === "panoramica") {
        sp.delete("tab");
      } else {
        sp.set("tab", next);
      }
      const qs = sp.toString();
      router.replace(qs ? `/aziende/${id}?${qs}` : `/aziende/${id}`, {
        scroll: false,
      });
    },
    [id, router, searchParams],
  );

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [az, per, amb, att, ris, doc, mig] = await Promise.all([
        apiCall<Azienda>(`/api/v1/aziende/${id}`),
        apiCall<Persona[]>(`/api/v1/aziende/${id}/persone`).catch(() => []),
        apiCall<Ambiente[]>(`/api/v1/aziende/${id}/ambienti`).catch(() => []),
        apiCall<Attrezzatura[]>(`/api/v1/aziende/${id}/attrezzature`).catch(
          () => [],
        ),
        apiCall<ValutazioneRischio[]>(`/api/v1/aziende/${id}/rischi`).catch(
          () => [],
        ),
        apiCall<DocumentoGenerato[]>(`/api/v1/aziende/${id}/documents`).catch(
          () => [],
        ),
        apiCall<{ id: string }[]>(
          `/api/v1/aziende/${id}/misure-miglioramento`,
        ).catch(() => []),
      ]);
      setAzienda(az);
      setPersone(per);
      setAmbienti(amb);
      setAttrezzature(att);
      setRischi(ris);
      setDocumenti(doc);
      setMiglioramentoCount(mig.length);
    } catch {
      setError("Errore nel caricamento dei dati");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleGenerateDocs = async () => {
    setGeneratingDocs(true);
    try {
      await apiCall(`/api/v1/aziende/${id}/documents/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipi_documento: [
            "dvr_master",
            "allegato_mmc",
            "allegato_vdt",
            "allegato_stress",
            "allegato_gestanti",
            "allegato_incendio",
            "allegato_microclima",
            "allegato_microclima_severo",
            "allegato_biologico_alimentare",
            "allegato_biologico_asilo",
            "allegato_biologico_dentisti",
            "allegato_rischio_chimico",
            "pee_azienda",
            "pee_comune",
            "haccp",
            "haccp_forms",
            "duvri",
            "pos",
          ],
        }),
      });
      toast.success("Generazione documenti avviata");
      fetchData();
    } catch (err) {
      // B1 — surface the Italian "Sopralluogo incompleto: ..." gate
      // message that the API returns as 409. apiCall throws Error with
      // the server `detail` as the message, so the same toast covers
      // both the precondition gate and any other failure.
      toast.error(
        err instanceof Error
          ? err.message
          : "Generazione documenti fallita. Riprova.",
      );
    } finally {
      setGeneratingDocs(false);
    }
  };

  // B1 — "Genera documenti" is disabled until the sopralluogo has been
  // submitted at least once. The server-side gate is authoritative; this is
  // the UX guard so the button never looks clickable when it would 409.
  // Which of the two header buttons is the filled one, and what the survey
  // button is called, is decided in lib/azienda-actions (unit-tested).
  const headerActions = clientHeaderActions(azienda?.survey_status);

  // B4 — destructive action wired straight to the backend DELETE.
  // The dialog component handles the confirmation flow + spinner.
  async function handleDelete() {
    try {
      await apiCall(`/api/v1/aziende/${id}`, { method: "DELETE" });
      toast.success("Azienda eliminata");
      router.push("/aziende");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Eliminazione fallita. Riprova.",
      );
      throw err;
    }
  }

  // Persist the inline-edited descrizione_attivita from PanoramicaTab.
  // Optimistic local update so the editor doesn't flicker on save.
  const handleDescriptionChange = useCallback(
    async (text: string) => {
      if (!azienda) return;
      setAzienda({ ...azienda, descrizione_attivita: text });
      try {
        await apiCall<Azienda>(`/api/v1/aziende/${azienda.id}`, {
          method: "PUT",
          body: JSON.stringify({ descrizione_attivita: text }),
        });
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Salvataggio descrizione fallito. Riprova.",
        );
      }
    },
    [azienda],
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <p className="type-body">Caricamento...</p>
      </div>
    );
  }

  if (error || !azienda) {
    return (
      <div className="space-y-6">
        <Link
          href="/aziende"
          className="inline-flex items-center gap-1.5 text-13 font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Torna alle aziende
        </Link>
        <div className="rounded-md border border-[rgba(234,34,97,0.25)] bg-[rgba(234,34,97,0.04)] p-10 text-center">
          <p className="text-sm text-[#b51648]">
            {error || "Azienda non trovata"}
          </p>
        </div>
      </div>
    );
  }

  const city =
    azienda.sede_operativa_citta ||
    azienda.sede_legale_citta ||
    "Sede non specificata";

  return (
    <div className="space-y-6">
      {/* Breadcrumb back */}
      <Link
        href="/aziende"
        className="-mb-2 inline-flex items-center gap-1.5 text-13 font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
        Aziende
      </Link>

      {/* Header. Stacks below `sm`: the action buttons and a ragione sociale
          cannot share a row on a phone, and `shrink-0` on the button group used
          to hold the whole page open at 596px. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            {/* Wraps on a phone, truncates from `sm` up. At 390px the ellipsis
                was eating 120px of the ragione sociale — the one label that
                tells the operator which fascicolo they are standing in. */}
            <h1 className="type-h1 break-words sm:truncate">
              {azienda.ragione_sociale}
            </h1>
            {(() => {
              const meta = surveyStatusMeta(azienda.survey_status);
              return (
                <StatusPill className={meta.badge}>{meta.label}</StatusPill>
              );
            })()}
          </div>
          <p className="type-body mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <MapPin
              className="h-3.5 w-3.5 text-muted-foreground"
              strokeWidth={1.75}
            />
            <span>{city}</span>
            {azienda.codice_ateco && (
              <>
                <span className="text-[#c2c6d2]">·</span>
                <span className="type-eyebrow !tracking-wider">ATECO</span>
                <span className="tnum text-13 text-label">
                  {azienda.codice_ateco}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {/* The two buttons keep their places; the filled one is whichever
              works right now, so the page never leads with a dead button. */}
          <Button
            type="button"
            size="lg"
            variant={headerActions.primary === "survey" ? "default" : "outline"}
            onClick={() => router.push(`/survey/${id}`)}
          >
            <ClipboardList aria-hidden strokeWidth={1.75} />
            {headerActions.surveyLabel}
          </Button>
          {/* The wrapper carries the tooltip: a disabled button takes no
              pointer events, so a `title` on it would never show. */}
          <span className="inline-flex" title={headerActions.generateHint}>
            <Button
              type="button"
              size="lg"
              variant={
                headerActions.primary === "generate" ? "default" : "outline"
              }
              onClick={handleGenerateDocs}
              disabled={generatingDocs || headerActions.generateBlocked}
              aria-describedby={
                headerActions.generateHint ? "genera-documenti-hint" : undefined
              }
            >
              <FileText aria-hidden strokeWidth={1.75} />
              {generatingDocs ? "Avvio in corso..." : "Genera documenti"}
            </Button>
            {headerActions.generateHint && (
              <span id="genera-documenti-hint" className="sr-only">
                {headerActions.generateHint}
              </span>
            )}
          </span>
          {isAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Altre azioni"
                // `cn`, because the helper's raw string still carries the base
                // `border-transparent`, which wins over the variant's border.
                className={cn(
                  buttonVariants({ variant: "outline", size: "icon-lg" }),
                )}
              >
                <MoreHorizontal aria-hidden strokeWidth={1.75} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  className="min-h-9"
                  onClick={() => router.push(`/aziende/${id}/edit`)}
                >
                  <Pencil aria-hidden strokeWidth={1.75} />
                  Modifica anagrafica
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-9"
                  variant="destructive"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 aria-hidden strokeWidth={1.75} />
                  Elimina azienda
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* One strip of figures, on every tab. It replaces the six boxed tiles
          and the "Composizione operativa" panel of the Panoramica tab. */}
      <FigureStrip
        label="Riepilogo azienda"
        columns={6}
        figures={clientFigures({
          persone: persone.length,
          ambienti: ambienti.length,
          attrezzature: attrezzature.length,
          rischi,
          documenti: documenti.length,
          dipendentiDichiarati: azienda.numero_dipendenti_dichiarati,
          metraturaTotale: azienda.metratura_totale,
        })}
      />

      <DeleteAziendaDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        ragioneSociale={azienda.ragione_sociale}
        onConfirm={handleDelete}
      />

      <NextStepsPanel
        azienda={azienda}
        ambienti={ambienti}
        rischi={rischi}
        documenti={documenti}
        miglioramentoCount={miglioramentoCount}
        callbacks={{
          onResumeSurvey: () => router.push(`/survey/${id}`),
          onOpenDescrizione: () => {
            handleTabChange("panoramica");
            // Wait two frames so the tab content is mounted before scrolling.
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                document
                  .getElementById("descrizione-attivita")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              });
            });
          },
          // When no applicable rischi exist yet, jump straight to the
          // standalone editor — the rischi tab would just show an empty
          // state with the same CTA. With rischi present the tab is the
          // right landing (it surfaces measures coverage / level
          // distribution).
          onOpenRischi: () =>
            rischi.some((r) => r.applicabile)
              ? handleTabChange("rischi")
              : router.push(`/assessments/risk/${id}`),
          onEditRischi: () => router.push(`/assessments/risk/${id}`),
          onOpenAssessments: () => router.push(`/assessments?azienda=${id}`),
          onOpenMiglioramento: () => handleTabChange("miglioramento"),
          onOpenDocumenti: () => handleTabChange("documenti"),
          onGenerateDocs: handleGenerateDocs,
          generatingDocs,
        }}
      />

      {/* Tabs — order matches the survey wizard (M3): Ambienti precedes
           Persone. M5 keeps the active tab in sync with `?tab=`. */}
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        {/* Seven nowrap tabs need ~1050px and had nowhere to go, so they held
            the whole document open at 1057px on a 390px phone. They scroll now.
            `pb-1.5` because `overflow-x-auto` also clips the y-axis, and the
            active tab's underline is positioned at `bottom-[-5px]`. */}
        <TabsList
          variant="line"
          className="h-auto w-full justify-start gap-6 overflow-x-auto border-b border-border pb-1.5"
        >
          <TabsTrigger
            value="panoramica"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <Building2 className="mr-1.5 h-3.5 w-3.5" />
            Panoramica
          </TabsTrigger>
          <TabsTrigger
            value="ambienti"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <Warehouse className="mr-1.5 h-3.5 w-3.5" />
            Ambienti
            {ambienti.length > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs font-medium text-label tnum">
                {ambienti.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="persone"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <Users className="mr-1.5 h-3.5 w-3.5" />
            Persone
            {persone.length > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs font-medium text-label tnum">
                {persone.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="attrezzature"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <Wrench className="mr-1.5 h-3.5 w-3.5" />
            Attrezzature
            {attrezzature.length > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs font-medium text-label tnum">
                {attrezzature.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="rischi"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
            Rischi
            {rischi.length > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs font-medium text-label tnum">
                {rischi.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="miglioramento"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <Target className="mr-1.5 h-3.5 w-3.5" />
            Miglioramento
          </TabsTrigger>
          <TabsTrigger
            value="documenti"
            className="min-h-9 text-13 font-medium text-muted-foreground data-active:text-foreground"
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            Documenti
            {documenti.length > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-muted px-1 text-xs font-medium text-label tnum">
                {documenti.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="panoramica" className="mt-6">
          <PanoramicaTab
            azienda={azienda}
            onDescriptionChange={handleDescriptionChange}
          />
        </TabsContent>

        <TabsContent value="ambienti" className="mt-6">
          <AmbientiTab
            aziendaId={azienda.id}
            ambienti={ambienti}
            attrezzature={attrezzature}
            persone={persone}
            rischi={rischi}
          />
        </TabsContent>

        <TabsContent value="persone" className="mt-6">
          <PersoneTab persone={persone} ambienti={ambienti} />
        </TabsContent>

        <TabsContent value="attrezzature" className="mt-6">
          <AttrezzatureTab
            attrezzature={attrezzature}
            ambienti={ambienti}
          />
        </TabsContent>

        <TabsContent value="rischi" className="mt-6">
          <RischiTab
            aziendaId={azienda.id}
            rischi={rischi}
            ambienti={ambienti}
            onMeasuresSaved={fetchData}
          />
        </TabsContent>

        <TabsContent value="miglioramento" className="mt-6">
          <MiglioramentoTab aziendaId={azienda.id} />
        </TabsContent>

        <TabsContent value="documenti" className="mt-6">
          <DocumentiTab
            aziendaId={azienda.id}
            documenti={documenti}
            onRefresh={fetchData}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
