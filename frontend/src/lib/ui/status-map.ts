import type { AccentKey } from "@/components/cards/Monogram";

import { SURVEY_STEP_COUNT } from "../survey-steps.ts";

export type SurveyStatusKey =
  | "draft"
  | "in_progress"
  | "completed"
  | "firmato"
  | "in_revisione";

export type StatusMeta = {
  label: string;
  badge: string;
  accent: AccentKey;
};

export const SURVEY_STATUS_META: Record<SurveyStatusKey, StatusMeta> = {
  draft: {
    label: "Bozza",
    badge: "bg-info/10 text-info border border-info/25",
    accent: "sky",
  },
  in_progress: {
    label: "In corso",
    badge:
      "bg-[rgba(0,61,116,0.08)] text-primary border border-[rgba(0,61,116,0.2)]",
    accent: "amber",
  },
  completed: {
    label: "Completato",
    badge:
      "bg-[rgba(21,190,83,0.18)] text-success border border-[rgba(21,190,83,0.4)]",
    accent: "emerald",
  },
  firmato: {
    label: "Firmato",
    badge:
      "bg-[rgba(21,190,83,0.18)] text-success border border-[rgba(21,190,83,0.4)]",
    accent: "navy",
  },
  in_revisione: {
    label: "In revisione",
    badge: "bg-[rgba(27,85,148,0.1)] text-info border border-[rgba(27,85,148,0.28)]",
    accent: "sky",
  },
};

const FALLBACK: SurveyStatusKey = "draft";

/**
 * Steps of the sopralluogo wizard (the API accepts step 1 to 7). The number
 * is the wizard's own list, so "Passo N di 7" cannot drift from it.
 */
export const SURVEY_STEPS = SURVEY_STEP_COUNT;

const STEP_STATUS = /^step_(\d+)$/;

/**
 * The furthest step saved, when the status is "step_N": what the API stores
 * once the wizard has reported a step through `PUT /survey/step/N` (backend
 * survey.py). Any other status names no step.
 */
export function surveyStep(raw: string | undefined | null): number | null {
  const match = STEP_STATUS.exec(raw ?? "");
  if (!match) return null;
  const step = Number(match[1]);
  return step >= 1 ? Math.min(step, SURVEY_STEPS) : null;
}

export function surveyStatusKey(raw: string | undefined | null): SurveyStatusKey {
  if (raw && Object.hasOwn(SURVEY_STATUS_META, raw)) {
    return raw as SurveyStatusKey;
  }
  // A survey with a saved step is under way: it used to fall through to the
  // draft badge and sat under the wrong chip.
  if (surveyStep(raw) !== null) return "in_progress";
  return FALLBACK;
}

export function surveyStatusMeta(raw: string | undefined | null): StatusMeta {
  return SURVEY_STATUS_META[surveyStatusKey(raw)];
}

// H9 — single source of truth for status filter buckets used by Aziende
// list, Sopralluoghi list, and Dashboard KPIs. "Completed" is the only
// fuzzy bucket: it covers both `completed` and `firmato` because both
// represent a delivered sopralluogo.
export type SurveyStatusBucket = "all" | "draft" | "in_progress" | "in_revisione" | "completed";

export function statusBucketFor(raw: string | undefined | null): Exclude<SurveyStatusBucket, "all"> {
  const key = surveyStatusKey(raw);
  if (key === "firmato") return "completed";
  return key;
}

export function matchesBucket(
  raw: string | undefined | null,
  bucket: SurveyStatusBucket,
): boolean {
  if (bucket === "all") return true;
  return statusBucketFor(raw) === bucket;
}
