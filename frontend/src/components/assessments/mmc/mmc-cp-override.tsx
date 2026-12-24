"use client";

import { useEffect, useMemo, useState } from "react";
import { type UseFormReturn } from "react-hook-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { localNioshCp, resolveAutoCp, type ServerNioshCp } from "./mmc-cp";
import type { MmcFormValues } from "./mmc-form";
import { Select } from "@/components/ui/select";

export function MmcCpOverride({
  form,
  onAutoCpChange,
}: {
  form: UseFormReturn<MmcFormValues>;
  onAutoCpChange?: (cp: number | null) => void;
}) {
  const sesso = form.watch("worker_sesso");
  const eta = form.watch("worker_eta");
  const override = form.watch("cp_override");
  const motivazione = form.watch("cp_motivazione");

  // The proposal is computed, not stored: the local table at once, so the
  // display is right *immediately* for the current (sesso, eta) pair (the
  // "stale 20 kg until next interaction" flash QA flagged as H-04, US-3.2),
  // and the server's canonical NIOSH value once it has answered for this
  // same worker.
  const local = useMemo(() => localNioshCp(sesso, eta), [sesso, eta]);
  const [server, setServer] = useState<ServerNioshCp | null>(null);
  const proposal = resolveAutoCp(local, server, sesso, eta);
  const autoCp = proposal?.cp ?? null;
  const fascia = proposal?.fascia ?? null;
  const [editing, setEditing] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Open the editor when the motivazione is rejected on submit, otherwise the
  // error renders inside a collapsed panel and nobody sees it.
  const motivazioneError = form.formState.errors.cp_motivazione?.message;
  useEffect(() => {
    if (!motivazioneError) return;
    const t = setTimeout(() => setEditing(true), 0);
    return () => clearTimeout(t);
  }, [motivazioneError]);

  useEffect(() => {
    onAutoCpChange?.(autoCp);
  }, [autoCp, onAutoCpChange]);

  useEffect(() => {
    if (!local) return;
    const ctrl = new AbortController();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    fetch(
      `${apiUrl}/api/v1/calculate/niosh-cp?sesso=${sesso}&eta=${eta}`,
      { signal: ctrl.signal },
    )
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { cp: number; fascia: string }) => {
        setServer({ sesso, eta, cp: d.cp, fascia: d.fascia });
        setLookupError(null);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        // The local value is already on screen; just surface the offline
        // hint.
        setLookupError("Lookup offline — valore calcolato localmente");
      });
    return () => ctrl.abort();
  }, [sesso, eta, local]);

  const effectiveCp = override ?? autoCp;

  return (
    <Card>
      <CardHeader className="border-b">
        <CardTitle className="text-sm">Lavoratore e Costante di Peso (CP)</CardTitle>
        <CardDescription className="text-13">
          CP deriva da sesso e fascia d&apos;eta secondo NIOSH ISO 11228-1.
          Puoi modificare il valore fornendo una motivazione.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="worker-sesso" className="text-13">
              Sesso lavoratore
            </Label>
            <Select
              id="worker-sesso" size="sm" className="w-auto"
              {...form.register("worker_sesso")}
            >
              <option value="M">Maschio</option>
              <option value="F">Femmina</option>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="worker-eta" className="text-13">
              Eta (anni)
            </Label>
            <Input
              id="worker-eta"
              type="number"
              min={15}
              max={70}
              {...form.register("worker_eta", { valueAsNumber: true })}
            />
            {form.formState.errors.worker_eta?.message && (
              <p className="text-13 text-danger-ink">
                {form.formState.errors.worker_eta.message}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/30 p-3">
          <span className="text-sm">CP effettivo:</span>
          <span className="text-base font-semibold tabular-nums">
            {effectiveCp ?? "—"} kg
          </span>
          {override === undefined ? (
            <Badge variant="secondary">Auto</Badge>
          ) : (
            <Badge className="bg-[rgba(245,158,11,0.18)] text-warning-ink ring-1 ring-[rgba(245,158,11,0.36)]">
              Modificato
            </Badge>
          )}
          {fascia && override === undefined && (
            <span className="text-13 text-muted-foreground">
              fascia: {fascia}
            </span>
          )}
          {!editing && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(true)}
            >
              Modifica CP
            </Button>
          )}
        </div>

        {lookupError && (
          <p className="text-13 text-warning-ink">
            {lookupError}
          </p>
        )}

        {editing && (
          <div className="grid gap-3 rounded-md border border-[rgba(155,104,41,0.26)] bg-[rgba(155,104,41,0.05)] p-3">
            <div className="grid gap-1.5">
              <Label htmlFor="cp-override" className="text-13">
                Nuovo valore CP (kg)
              </Label>
              <Input
                id="cp-override"
                type="number"
                step="0.5"
                min={1}
                {...form.register("cp_override", {
                  setValueAs: (v) =>
                    v === "" || v === null || v === undefined
                      ? undefined
                      : Number(v),
                })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="cp-motivazione" className="text-13">
                Motivazione (obbligatoria, min. 5 caratteri)
              </Label>
              <textarea
                id="cp-motivazione"
                rows={2}
                className={cn(
                  "min-h-16 rounded-md border bg-background px-3 py-2 text-sm",
                  motivazioneError && "border-danger",
                )}
                {...form.register("cp_motivazione")}
              />
              {motivazioneError && (
                <p className="text-13 text-danger-ink">{motivazioneError}</p>
              )}
              <p className="text-13 text-muted-foreground">
                Caratteri: {motivazione?.length ?? 0}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  form.setValue("cp_override", undefined);
                  form.setValue("cp_motivazione", "");
                  setEditing(false);
                }}
              >
                Annulla
              </Button>
              <Button type="button" onClick={() => setEditing(false)}>
                Applica
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
