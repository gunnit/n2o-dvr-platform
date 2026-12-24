"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import {
  STEP_INDEX,
  SURVEY_STEP_LIST as STEPS,
  stepRows,
  stepToReport,
} from "@/lib/survey-steps";
import { isSurveySubmitted } from "@/lib/next-steps";
import { cn } from "@/lib/utils";
import { validateCodiceAteco } from "@/lib/validators/azienda";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  CloudUpload,
  Lock,
  AlertCircle,
} from "lucide-react";
import type {
  Azienda,
  Persona,
  Ambiente,
  Attrezzatura,
  SostanzaChimica,
} from "@/types";

import { StepAzienda } from "./steps/step-azienda";
import { StepPersone } from "./steps/step-persone";
import { StepAmbienti } from "./steps/step-ambienti";
import { StepAttrezzature } from "./steps/step-attrezzature";
import { StepDpiRischi } from "./steps/step-dpi-rischi";
import { StepSostanze } from "./steps/step-sostanze";
import { StepRiepilogo } from "./steps/step-riepilogo";
import { SectorSuggestions } from "./sector-suggestions";
import { SurveyStepNav } from "./survey-step-nav";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// The steps, their order and what the step list shows live in
// `lib/survey-steps.ts`. Re-exported because the riepilogo's "modifica"
// buttons import the lookup from here.
export { STEP_INDEX };
export type { SurveyStepKey } from "@/lib/survey-steps";

export interface SurveyData {
  azienda: Partial<Azienda>;
  persone: Persona[];
  ambienti: Ambiente[];
  attrezzature: Attrezzatura[];
  sostanze: SostanzaChimica[];
}

interface SurveyWizardProps {
  aziendaId: string;
  initialData?: Partial<SurveyData>;
}

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 300 : -300,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (direction: number) => ({
    x: direction > 0 ? -300 : 300,
    opacity: 0,
  }),
};

export function SurveyWizard({ aziendaId, initialData }: SurveyWizardProps) {
  const initialSurveyStatus = initialData?.azienda?.survey_status ?? "draft";
  const initialSignedAt = initialData?.azienda?.firma_signed_at ?? null;

  // US-1.6: if the survey arrives already "firmato" the wizard locks nav
  // to the last (riepilogo) step until the operator opens an audited
  // revision. Anything else (draft, step_1..n, in_revisione, completed)
  // allows free navigation. Index stays in sync with STEPS.length-1 so
  // inserting a new step doesn't break the lock.
  const [surveyStatus, setSurveyStatus] =
    useState<string>(initialSurveyStatus);
  const [signedAt, setSignedAt] = useState<string | null>(initialSignedAt);

  const isSigned = surveyStatus === "firmato";
  const riepilogoIndex = STEPS.length - 1;

  const [currentStep, setCurrentStep] = useState(
    isSigned ? riepilogoIndex : 0
  );
  const [direction, setDirection] = useState(0);
  const [saving, setSaving] = useState(false);
  // B-01 (US-1.1): when the operator clicks "Avanti" on a step with
  // validation errors we flip this flag so the failing step forces its
  // inline errors to render (the fields' own onBlur paths don't fire on a
  // never-touched empty field). Cleared whenever the operator moves off
  // the step so they don't stay highlighted between visits.
  const [showValidationErrors, setShowValidationErrors] = useState(false);

  // H1: track which steps the operator has actually opened. Combined with
  // content-based completion this lets us:
  //  - mark optional steps "complete" only after a deliberate visit
  //  - allow stepper-circle navigation only to already-seen steps
  // Step 0 is always considered visited (it's the wizard's landing step).
  // BUG-4: the in-memory Set reseeded to {0} on every page reload, so
  // returning to a partially-completed survey left every step locked
  // behind a "Step non ancora visitato" tooltip while the side panel
  // showed them as ✅. We now hydrate from localStorage (per aziendaId)
  // so a refresh preserves nav, and persist on every change.
  const visitedStorageKey = `dvr-survey-visited:${aziendaId}`;
  const [visited, setVisited] = useState<Set<number>>(() => {
    if (typeof window === "undefined") return new Set([0]);
    try {
      const raw = window.localStorage.getItem(visitedStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as number[];
        if (Array.isArray(parsed)) {
          return new Set([0, ...parsed.filter((n) => Number.isInteger(n))]);
        }
      }
    } catch {
      // Corrupt entry — fall through to the default seed.
    }
    return new Set([0]);
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        visitedStorageKey,
        JSON.stringify(Array.from(visited)),
      );
    } catch {
      // Quota exceeded or storage disabled — silent. This is a UX
      // optimization, not a data path.
    }
  }, [visited, visitedStorageKey]);

  const [data, setData] = useState<SurveyData>({
    azienda: initialData?.azienda ?? {},
    persone: initialData?.persone ?? [],
    ambienti: initialData?.ambienti ?? [],
    attrezzature: initialData?.attrezzature ?? [],
    sostanze: initialData?.sostanze ?? [],
  });

  // Keep the wizard pinned on the Riepilogo step whenever the survey is
  // signed — step-navigation handlers short-circuit below, but if the
  // user arrives deep-linked to an earlier step we still want to bounce
  // them to the last step.
  useEffect(() => {
    if (isSigned && currentStep !== riepilogoIndex) {
      setCurrentStep(riepilogoIndex);
    }
  }, [isSigned, currentStep, riepilogoIndex]);

  const updateAzienda = useCallback(
    (fields: Partial<Azienda>) => {
      setData((prev) => ({ ...prev, azienda: { ...prev.azienda, ...fields } }));
    },
    []
  );

  // H6: autosave step-1 azienda edits to /api/v1/aziende/{id} so the
  // canonical record (and dashboard / company detail screens) stays in
  // sync with the wizard. Debounced 800ms; only fires when at least one
  // editable field has changed from the initial snapshot. Backend uses
  // `exclude_unset` so sending the partial payload is safe.
  const initialAziendaRef = useRef<Partial<Azienda>>(initialData?.azienda ?? {});
  // Only the fields the operator can edit on Step 1 — we deliberately
  // skip server-managed columns (id, organization_id, survey_status,
  // firma_*, timestamps, AI-generated descrizione_attivita) so autosave
  // never accidentally clobbers them.
  const AUTOSAVE_FIELDS: (keyof Azienda)[] = [
    "ragione_sociale",
    "partita_iva",
    "codice_ateco",
    "attivita",
    "sede_legale_via",
    "sede_legale_citta",
    "sede_operativa_via",
    "sede_operativa_citta",
    "orario_lavoro",
    "metratura_totale",
    "zona_sismica",
  ];
  useEffect(() => {
    if (isSigned) return;
    const a = data.azienda;
    const base = initialAziendaRef.current;
    const diff: Partial<Azienda> = {};
    let dirty = false;
    for (const key of AUTOSAVE_FIELDS) {
      const next = a[key];
      const prev = base[key];
      if (next !== prev) {
        // @ts-expect-error indexed assignment across the union types is
        // safe because we restrict `key` to AUTOSAVE_FIELDS above.
        diff[key] = next;
        dirty = true;
      }
    }
    if (!dirty) return;
    // Skip pushes when ragione_sociale is still empty — the record
    // requires it server-side and we'd just get a 422.
    if (!a.ragione_sociale?.trim()) return;
    const handle = setTimeout(async () => {
      setSaving(true);
      try {
        const sessionRes = await fetch("/api/auth/session");
        const session = await sessionRes.json();
        const token = session?.accessToken;
        const res = await fetch(`${API_URL}/api/v1/aziende/${aziendaId}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(diff),
        });
        if (res.ok) {
          // Reset the baseline so subsequent edits compute a fresh diff
          // instead of re-sending the same fields on every keystroke.
          initialAziendaRef.current = { ...initialAziendaRef.current, ...diff };
        }
      } catch {
        // Silent — autosave is best-effort. The "Completa Sopralluogo"
        // POST will surface any persistence errors loudly.
      } finally {
        setSaving(false);
      }
    }, 800);
    return () => clearTimeout(handle);
    // AUTOSAVE_FIELDS is a stable literal; only the live azienda payload
    // and aziendaId can actually change here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.azienda, aziendaId, isSigned]);

  const updatePersone = useCallback((persone: Persona[]) => {
    setData((prev) => ({ ...prev, persone }));
  }, []);

  const updateAmbienti = useCallback((ambienti: Ambiente[]) => {
    setData((prev) => ({ ...prev, ambienti }));
  }, []);

  const updateAttrezzature = useCallback((attrezzature: Attrezzatura[]) => {
    setData((prev) => ({ ...prev, attrezzature }));
  }, []);

  const updateSostanze = useCallback((sostanze: SostanzaChimica[]) => {
    setData((prev) => ({ ...prev, sostanze }));
  }, []);

  // Per-step validation (H1/H2/H7). Returns the list of operator-facing
  // error messages for the step; empty list means the step is ready to
  // advance. Required-step content rules (post-2026-04-30 rischi extract):
  //  - 0 azienda: ragione sociale + valid P.IVA (11 digits) + valid ATECO
  //    (NN.NN or NN.NN.NN)
  //  - 1 ambienti: at least one record
  //  - 3 persone: at least one record AND at least one with ruolo_rspp
  //  - 6 riepilogo: all upstream required steps complete + signature
  // Optional steps (2 attrezzature, 4 dpi_rischi, 5 sostanze) always pass.
  // Rischi is no longer in the wizard — it lives on /assessments/risk/[id].
  const validationForStep = useCallback(
    (step: number): { field?: string; message: string }[] => {
      const errors: { field?: string; message: string }[] = [];
      if (step === 0) {
        const a = data.azienda;
        if (!a.ragione_sociale || !a.ragione_sociale.trim()) {
          errors.push({
            field: "ragione_sociale",
            message: "Ragione sociale: campo obbligatorio",
          });
        }
        // P.IVA is required for the step to be "complete" (H1 spec). Match
        // the 11-digit regex when present; treat empty as missing.
        if (!a.partita_iva || !a.partita_iva.trim()) {
          errors.push({
            field: "partita_iva",
            message: "Partita IVA: campo obbligatorio (11 cifre)",
          });
        } else if (!/^\d{11}$/.test(a.partita_iva.trim())) {
          errors.push({
            field: "partita_iva",
            message: "Partita IVA: deve essere di 11 cifre",
          });
        }
        if (!a.codice_ateco || !a.codice_ateco.trim()) {
          errors.push({
            field: "codice_ateco",
            message: "Codice ATECO: campo obbligatorio (formato NN.NN o NN.NN.NN)",
          });
        } else {
          // Shared with /aziende/new and mirrored from the backend schema —
          // three copies of this rule used to disagree about whether 45.20.1
          // was valid (P1-3).
          const atecoErr = validateCodiceAteco(a.codice_ateco);
          if (atecoErr) {
            errors.push({ field: "codice_ateco", message: `Codice ATECO: ${atecoErr}` });
          }
        }
      } else if (step === 1) {
        if (data.ambienti.length === 0) {
          errors.push({
            message: "Aggiungi almeno un ambiente per continuare",
          });
        }
      } else if (step === 3) {
        if (data.persone.length === 0) {
          errors.push({
            message: "Aggiungi almeno una persona per continuare",
          });
        } else if (!data.persone.some((p) => p.ruolo_rspp)) {
          errors.push({
            message: "Designa almeno un RSPP tra le persone inserite",
          });
        }
      } else if (step === STEP_INDEX.riepilogo) {
        // Riepilogo is "complete" only when every upstream required step
        // is content-complete and the survey is signed. We don't recurse
        // through validationForStep here because that would cause a
        // dependency cycle; instead we re-check the invariants directly.
        // Note: rischi was removed from the gate 2026-04-30 — it's no
        // longer a wizard step and the DVR generator gracefully degrades
        // when no valutazioni exist.
        const a = data.azienda;
        if (
          !a.ragione_sociale?.trim() ||
          !a.partita_iva ||
          !/^\d{11}$/.test(a.partita_iva.trim()) ||
          !a.codice_ateco ||
          validateCodiceAteco(a.codice_ateco) !== undefined
        ) {
          errors.push({
            message: "Completa i dati azienda prima di firmare",
          });
        }
        if (data.ambienti.length === 0) {
          errors.push({
            message: "Aggiungi almeno un ambiente prima di firmare",
          });
        }
        if (data.persone.length === 0 || !data.persone.some((p) => p.ruolo_rspp)) {
          errors.push({
            message:
              "Designa almeno un RSPP tra le persone prima di firmare",
          });
        }
        if (!isSigned) {
          errors.push({ message: "Firma del cliente mancante" });
        }
      }
      return errors;
    },
    [data, isSigned],
  );

  // H1: a step is "complete" when (required ⇒ content-validated) or
  // (optional ⇒ seen). "Seen" was originally just `visited.has(step)`,
  // but `visited` is in-memory and reseeds to {0} on every mount, so a
  // page reload (or arriving at a survey that's already been worked on)
  // would leave every optional step grey forever. We now also treat an
  // optional step as complete when:
  //   - currentStep > step → Avanti always visits, so being past it
  //     proves the operator walked through it in some session
  //   - isSigned → the survey is firmato, every upstream step is by
  //     definition reviewed-and-confirmed
  const isStepComplete = useCallback(
    (step: number): boolean => {
      const meta = STEPS[step];
      if (!meta) return false;
      if (meta.required) {
        return validationForStep(step).length === 0;
      }
      return visited.has(step) || currentStep > step || isSigned;
    },
    [validationForStep, visited, currentStep, isSigned],
  );

  // What the step list shows: state, and whether a row can be opened.
  const stepList = useMemo(
    () =>
      stepRows({
        currentStep,
        isSigned,
        visited,
        complete: STEPS.map((_, index) => isStepComplete(index)),
      }),
    [currentStep, isSigned, visited, isStepComplete],
  );

  const currentStepErrors = useMemo(
    () => validationForStep(currentStep),
    [validationForStep, currentStep],
  );

  const goToStep = useCallback(
    (step: number) => {
      // US-1.6 AC4: when the survey is firmato, the only reachable step
      // is Riepilogo. Any navigation attempt bounces there.
      if (isSigned && step !== riepilogoIndex) return;
      setDirection(step > currentStep ? 1 : -1);
      setCurrentStep(step);
      setShowValidationErrors(false);
      setVisited((prev) => {
        if (prev.has(step)) return prev;
        const next = new Set(prev);
        next.add(step);
        return next;
      });
    },
    [currentStep, isSigned, riepilogoIndex]
  );

  // H7: when validation fails on Avanti, find the first invalid field DOM
  // node (matching the validator's `field` key against an element id) and
  // smooth-scroll it into view. We defer to a microtask so React has time
  // to flip showValidationErrors and re-render the inline error markup
  // before we read getBoundingClientRect.
  const scrollFirstInvalidIntoView = useCallback(
    (errors: { field?: string; message: string }[]) => {
      if (typeof window === "undefined") return;
      const firstWithField = errors.find((e) => e.field);
      const targetId = firstWithField?.field;
      requestAnimationFrame(() => {
        const node = targetId ? document.getElementById(targetId) : null;
        const firstInvalid: HTMLElement | null =
          node ?? document.querySelector<HTMLElement>(".border-destructive");
        firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    },
    [],
  );

  // Tells the server how far the survey got, which is what moves it from
  // "Bozza" to "In corso" on the dashboard and in the clients list. The
  // fields themselves are saved as the operator types (step 1) or through
  // their own endpoints (the other steps), so the body carries no data.
  // Best effort, like the autosave: a failed call costs a label, never the
  // operator's work, and the next "Avanti" reports again.
  const reportStep = useCallback(
    async (stepIndex: number) => {
      const step = stepToReport(stepIndex, surveyStatus);
      if (step === null) return;
      try {
        const sessionRes = await fetch("/api/auth/session");
        const session = await sessionRes.json();
        const token = session?.accessToken;
        const res = await fetch(
          `${API_URL}/api/v1/aziende/${aziendaId}/survey/step/${step}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ data: {} }),
          },
        );
        if (!res.ok) return;
        const payload = (await res.json()) as { survey_status?: string };
        const next = payload.survey_status;
        if (!next) return;
        // An answer that arrives after the signature must not unlock the
        // wizard again: a status that says "handed in" is never replaced by
        // a step.
        setSurveyStatus((prev) => (isSurveySubmitted(prev) ? prev : next));
      } catch {
        // Offline on site, or the session ran out: nothing to tell the
        // operator here, the screens that save data do that.
      }
    },
    [aziendaId, surveyStatus],
  );

  const goNext = useCallback(() => {
    if (isSigned) return;
    const meta = STEPS[currentStep];
    const errors = validationForStep(currentStep);
    // H2/H7: required steps must pass content validation before we let
    // the operator advance. Optional steps fall through to the navigation
    // path even when validationForStep returns issues (today none of the
    // optional steps emit any, but we keep the gate explicit).
    if (meta?.required && errors.length > 0) {
      setShowValidationErrors(true);
      toast.error(errors[0].message, {
        description:
          errors.length > 1
            ? `Altri ${errors.length - 1} campo/i da correggere prima di avanzare`
            : "Compila i campi obbligatori prima di proseguire",
      });
      scrollFirstInvalidIntoView(errors);
      return;
    }
    if (currentStep < STEPS.length - 1) {
      void reportStep(currentStep);
      setDirection(1);
      const nextStep = currentStep + 1;
      setCurrentStep(nextStep);
      setShowValidationErrors(false);
      setVisited((prev) => {
        if (prev.has(nextStep)) return prev;
        const next = new Set(prev);
        next.add(nextStep);
        return next;
      });
    }
  }, [
    currentStep,
    isSigned,
    validationForStep,
    scrollFirstInvalidIntoView,
    reportStep,
  ]);

  const goPrev = useCallback(() => {
    if (isSigned) return;
    if (currentStep > 0) {
      setDirection(-1);
      setCurrentStep((prev) => prev - 1);
    }
  }, [currentStep, isSigned]);

  // B-03 (US-1.6): "Completa Sopralluogo" must surface *why* it's blocked
  // instead of being a silent no-op. We check structural completeness
  // (ragione sociale + at-least-one ambiente/persona + at-least-one RSPP)
  // and the signed flag before hitting /survey/complete.
  const completionIssues = useMemo<string[]>(() => {
    const out: string[] = [];
    if (!data.azienda.ragione_sociale?.trim()) {
      out.push("Ragione sociale mancante");
    }
    if (data.persone.length === 0) {
      out.push("Nessuna persona inserita");
    }
    if (data.ambienti.length === 0) {
      out.push("Nessun ambiente inserito");
    }
    if (!data.persone.some((p) => p.ruolo_rspp)) {
      out.push("Manca un RSPP tra le persone");
    }
    if (!isSigned) {
      out.push("Firma del cliente mancante");
    }
    return out;
  }, [data, isSigned]);

  const handleComplete = useCallback(async () => {
    if (completionIssues.length > 0) {
      toast.error(completionIssues[0], {
        description:
          completionIssues.length > 1
            ? `Altri ${completionIssues.length - 1} prerequisito/i aperto/i`
            : undefined,
      });
      return;
    }
    setSaving(true);
    try {
      const sessionRes = await fetch("/api/auth/session");
      const session = await sessionRes.json();
      const token = session?.accessToken;

      const res = await fetch(
        `${API_URL}/api/v1/aziende/${aziendaId}/survey/complete`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(data),
        },
      );
      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(
          detail?.detail ?? `Errore completamento (${res.status})`,
        );
      }
      toast.success("Sopralluogo completato");
    } catch (err) {
      console.error("Error completing survey:", err);
      toast.error(
        err instanceof Error
          ? `Errore: ${err.message}`
          : "Errore durante il completamento",
      );
    } finally {
      setSaving(false);
    }
  }, [aziendaId, data, completionIssues]);

  // US-1.6: POST signed PNG → backend stamps server-side timestamp and
  // flips survey_status to "firmato". Returns the new lifecycle state so
  // the wizard can gate nav without a round-trip refetch.
  const handleSign = useCallback(
    async (signature: { dataUrl: string; signedByName?: string | null }) => {
      const sessionRes = await fetch("/api/auth/session");
      const session = await sessionRes.json();
      const token = session?.accessToken;

      const res = await fetch(
        `${API_URL}/api/v1/aziende/${aziendaId}/survey/sign`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            signature_data_url: signature.dataUrl,
            signed_by_name: signature.signedByName ?? null,
          }),
        }
      );

      if (!res.ok) {
        const detail = await res.json().catch(() => null);
        throw new Error(detail?.detail ?? `Errore firma (${res.status})`);
      }

      const payload = (await res.json()) as {
        survey_status: string;
        firma_signed_at: string;
        firma_signed_by_name: string | null;
      };

      setSurveyStatus(payload.survey_status);
      setSignedAt(payload.firma_signed_at);
      return payload;
    },
    [aziendaId]
  );

  // US-1.6 AC4: "Apri revisione" — flips status to in_revisione so the
  // wizard re-enables nav. The signature PNG stays on disk so we can show
  // a "previously signed at …" badge while in revision mode.
  const handleOpenRevision = useCallback(async () => {
    const sessionRes = await fetch("/api/auth/session");
    const session = await sessionRes.json();
    const token = session?.accessToken;

    const res = await fetch(
      `${API_URL}/api/v1/aziende/${aziendaId}/survey/revision`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }
    );

    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      throw new Error(detail?.detail ?? `Errore apertura revisione (${res.status})`);
    }

    const payload = (await res.json()) as { survey_status: string };
    setSurveyStatus(payload.survey_status);
  }, [aziendaId]);

  // Step renderer keyed by the step.key — using a numeric switch makes the
  // next reorder painful (rischi got pulled mid-list 2026-04-30 and every
  // numeric branch shifted). The key lookup stays in lock-step with STEPS.
  const renderStep = () => {
    const key = STEPS[currentStep]?.key;
    switch (key) {
      case "azienda":
        return (
          <StepAzienda
            aziendaId={aziendaId}
            data={data.azienda}
            onChange={updateAzienda}
            showAllErrors={showValidationErrors}
          />
        );
      case "ambienti":
        return (
          <StepAmbienti
            aziendaId={aziendaId}
            ambienti={data.ambienti}
            onChange={updateAmbienti}
          />
        );
      case "attrezzature":
        return (
          <StepAttrezzature
            aziendaId={aziendaId}
            ambienti={data.ambienti}
            attrezzature={data.attrezzature}
            onChange={updateAttrezzature}
          />
        );
      case "persone":
        return (
          <StepPersone
            aziendaId={aziendaId}
            persone={data.persone}
            ambienti={data.ambienti}
            onChange={updatePersone}
          />
        );
      case "dpi_rischi":
        return (
          <StepDpiRischi
            aziendaId={aziendaId}
            persone={data.persone}
            onChange={updatePersone}
          />
        );
      case "sostanze":
        return (
          <StepSostanze
            aziendaId={aziendaId}
            sostanze={data.sostanze}
            onChange={updateSostanze}
          />
        );
      case "riepilogo":
        return (
          <StepRiepilogo
            aziendaId={aziendaId}
            data={data}
            onGoToStep={goToStep}
            isSigned={isSigned}
            signedAt={signedAt}
            signedByName={data.azienda.firma_signed_by_name ?? null}
            onSign={handleSign}
            onOpenRevision={handleOpenRevision}
          />
        );
      default:
        return null;
    }
  };

  // H2/H7 — Avanti disabled when the current step is required and not
  // yet content-complete. The tooltip surfaces the precise reason so the
  // operator never sees a silently dead button.
  const currentStepMeta = STEPS[currentStep];
  const nextDisabled =
    isSigned ||
    (currentStepMeta?.required ?? false) && currentStepErrors.length > 0;
  const nextDisabledReason =
    !isSigned && currentStepErrors.length > 0
      ? currentStepErrors[0].message
      : "Compila i campi obbligatori prima di proseguire";

  // What holds the step, in one line: the first problem and how many more.
  const stepError =
    !isSigned && currentStepErrors.length > 0
      ? currentStepErrors.length > 1
        ? `${currentStepErrors[0].message} (+${currentStepErrors.length - 1})`
        : currentStepErrors[0].message
      : null;

  return (
    <div className="space-y-4 pb-28 xl:grid xl:grid-cols-[14rem_minmax(0,1fr)] xl:items-start xl:gap-8 xl:space-y-0">
      {/* The one progress element: a list beside the form from `xl`, one
          line over a thin bar below it. */}
      <SurveyStepNav
        rows={stepList}
        currentStep={currentStep}
        onSelect={goToStep}
      />

      <div className="min-w-0 space-y-4">
        {/* US-1.6: lock notice when the survey is firmato — nav is frozen
            until the operator opens an audited revision from the riepilogo. */}
        {isSigned && (
          <Callout
            tone="success"
            icon={<Lock className="h-4 w-4" strokeWidth={1.9} />}
            title="Sopralluogo firmato."
          >
            I passi sono bloccati. Per modificare, scegli «Apri revisione» nel
            riepilogo.
          </Callout>
        )}

        {/* Phase 8.4 — sector pre-population banner. Self-hides when
            there are no peer DVRs in this org. */}
        <SectorSuggestions aziendaId={aziendaId} />
        <section className="min-h-[500px] rounded-md border border-border bg-white p-4 sm:p-6">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={currentStep}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.3, ease: "easeInOut" }}
            >
              {renderStep()}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>

      {/* Sticky action bar. The step position is in the step list, so this
          bar only says whether the work is saved, and what holds Avanti. On
          a phone the reason gets a line of its own above the buttons: beside
          them it was cut to two words. */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-white px-4 py-3 sm:px-6 lg:left-64 lg:px-8">
        {stepError && (
          <p
            role="alert"
            className="mb-2 flex items-start gap-1.5 text-13 font-medium text-destructive sm:hidden"
          >
            <AlertCircle
              aria-hidden
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              strokeWidth={2.25}
            />
            <span>{stepError}</span>
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <p className="hidden items-center gap-2 whitespace-nowrap text-13 text-muted-foreground sm:flex">
            <CloudUpload
              aria-hidden
              className="h-4 w-4 shrink-0 text-success"
              strokeWidth={2}
            />
            {isSigned
              ? "Sopralluogo firmato"
              : saving
                ? "Salvataggio…"
                : "Bozza salvata"}
          </p>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none sm:gap-3">
            {stepError && (
              <p
                role="alert"
                className="hidden min-w-0 max-w-md items-center gap-1.5 text-13 font-medium text-destructive sm:flex"
              >
                <AlertCircle
                  aria-hidden
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={2.25}
                />
                <span className="truncate" title={stepError}>
                  {stepError}
                </span>
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="shrink-0"
              onClick={goPrev}
              disabled={currentStep === 0 || isSigned}
            >
              <ChevronLeft aria-hidden strokeWidth={2} />
              Indietro
            </Button>
            {currentStep < STEPS.length - 1 ? (
              <Button
                type="button"
                size="lg"
                className="shrink-0"
                onClick={goNext}
                disabled={nextDisabled}
                title={nextDisabled ? nextDisabledReason : undefined}
              >
                Avanti
                <ChevronRight aria-hidden strokeWidth={2} />
              </Button>
            ) : isSigned ? (
              // B-03 (Bug B): once the survey is firmato the firma itself
              // *is* the completion. The dashboard, activity log, and DVR
              // progress all roll firmato up to "DVR completato 100%". So
              // the bottom-right action no longer claims to "complete" —
              // it confirms the completed state and routes back to the
              // azienda page where documents and the firma badge live.
              <Link
                href={`/aziende/${aziendaId}`}
                className={cn(buttonVariants({ size: "lg" }), "shrink-0")}
              >
                <Check aria-hidden strokeWidth={2} />
                Sopralluogo completato
              </Link>
            ) : (
              <Button
                type="button"
                size="lg"
                className="shrink-0"
                onClick={handleComplete}
                disabled={saving || completionIssues.length > 0}
                title={
                  completionIssues.length > 0
                    ? `Prerequisiti mancanti: ${completionIssues.join(" • ")}`
                    : undefined
                }
              >
                {saving ? "Salvataggio…" : "Completa sopralluogo"}
                {!saving && <Check aria-hidden strokeWidth={2} />}
              </Button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
