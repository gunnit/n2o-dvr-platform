"use client";

// Rischio chimico (MoVaRisCh) — one scheda per product, as in N2O's model of
// 10.2026 (WeTransfer of 2026-12-15). A scheda can be narrowed to one worker
// or one ambiente; left open it covers every employee except the employer.
// The server computes P, Einal, Rinal, Ecute, Rcute, Rcum and the levels on
// every save, so this screen never does the maths itself.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { FlaskConical, Pencil, Sparkles, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiCall } from "@/lib/api-client";
import type { Ambiente, Azienda, Persona, SostanzaChimica } from "@/types";

// Option sets: the exact strings the server's MoVaRisCh calculator accepts.
const PROPRIETA = [
  "Solido - Nebbia",
  "Bassa Volatilità",
  "Media / Alta volatilità e Polveri fini",
  "Stato gassoso",
] as const;
const QUANTITA = ["< 0,1 Kg", "0,1 - 1 Kg", "1 - 10 Kg", "10 - 100 Kg", ">= 100 Kg"] as const;
const USO = ["Sistema chiuso", "Inclusione in matrice", "Uso controllato", "Uso dispersivo"] as const;
const CONTROLLO = [
  "Contenimento completo",
  "Aspirazione localizzata",
  "Segregazione / Separazione",
  "Ventilazione generale",
  "Manipolazione diretta",
] as const;
const TEMPO = ["< 15 minuti", "15 min - 2 ore", "2 - 4 ore", "4 - 6 ore", ">= 6 ore"] as const;
const DISTANZA = ["< 1 m", "1 - 3 m", "3 - 5 m", "5 - 10 m", ">= 10 m"] as const;
const CONTATTO = [
  "Nessun contatto",
  "Contatto accidentale",
  "Contatto discontinuo",
  "Contatto esteso",
] as const;

interface Esposizione {
  id: string;
  persona_id: string | null;
  sostanza_id: string | null;
  ambiente_id: string | null;
  proprieta_fisiche: string | null;
  quantita_classe: string | null;
  tipologia_uso: string | null;
  tipologia_controllo: string | null;
  tempo_esposizione: string | null;
  distanza_classe: string | null;
  via_cutanea_applicabile: boolean;
  contatto_cutaneo: string | null;
  p_score: number | string | null;
  rinal: number | string | null;
  rcute: number | string | null;
  rcum: number | string | null;
  zona: string | null;
  livello_salute: string | null;
  livello_sicurezza: string | null;
  is_cancerogeno: boolean;
  ai_suggested: boolean;
  note: string | null;
}

interface Suggestion {
  proprieta_fisiche: string;
  quantita_classe: string;
  tipologia_uso: string;
  tipologia_controllo: string;
  tempo_esposizione: string;
  distanza_classe: string;
  via_cutanea_applicabile: boolean;
  contatto_cutaneo: string;
  motivazione: string;
  confidence: number;
}

type FormState = {
  sostanza_id: string;
  persona_id: string;
  ambiente_id: string;
  proprieta_fisiche: string;
  quantita_classe: string;
  tipologia_uso: string;
  tipologia_controllo: string;
  tempo_esposizione: string;
  distanza_classe: string;
  via_cutanea_applicabile: boolean;
  contatto_cutaneo: string;
  note: string;
  ai_suggested: boolean;
};

const EMPTY_FORM: FormState = {
  sostanza_id: "",
  persona_id: "",
  ambiente_id: "",
  proprieta_fisiche: "",
  quantita_classe: "",
  tipologia_uso: "",
  tipologia_controllo: "",
  tempo_esposizione: "",
  distanza_classe: "< 1 m",
  via_cutanea_applicabile: false,
  contatto_cutaneo: "Nessun contatto",
  note: "",
  ai_suggested: false,
};

function fmt(value: number | string | null): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
}

function levelClass(level: string | null): string {
  switch (level) {
    case "Irrilevante":
    case "Basso":
      return "bg-[#15BE53] text-white";
    case "Superiore":
      return "bg-[#EF4444] text-white";
    case "Non Basso":
      return "bg-[#F59E0B] text-white";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function OptionSelect({
  id,
  label,
  value,
  options,
  onChange,
  placeholder = "— Seleziona —",
}: {
  id: string;
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    </div>
  );
}

export default function RischioChimicoAssessmentPage() {
  const params = useParams<{ aziendaId: string }>();
  const aziendaId = params.aziendaId;

  const [azienda, setAzienda] = useState<Azienda | null>(null);
  const [sostanze, setSostanze] = useState<SostanzaChimica[]>([]);
  const [persone, setPersone] = useState<Persona[]>([]);
  const [ambienti, setAmbienti] = useState<Ambiente[]>([]);
  const [rows, setRows] = useState<Esposizione[]>([]);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [motivazione, setMotivazione] = useState<string | null>(null);

  const reloadRows = useCallback(async () => {
    try {
      setRows(await apiCall<Esposizione[]>(`/api/v1/aziende/${aziendaId}/rischio-chimico`));
    } catch {
      /* keep the rows we have */
    }
  }, [aziendaId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [az, so, pe, am, ro] = await Promise.all([
          apiCall<Azienda>(`/api/v1/aziende/${aziendaId}`),
          apiCall<SostanzaChimica[]>(`/api/v1/aziende/${aziendaId}/sostanze-chimiche`).catch(() => []),
          apiCall<Persona[]>(`/api/v1/aziende/${aziendaId}/persone`).catch(() => []),
          apiCall<Ambiente[]>(`/api/v1/aziende/${aziendaId}/ambienti`).catch(() => []),
          apiCall<Esposizione[]>(`/api/v1/aziende/${aziendaId}/rischio-chimico`).catch(() => []),
        ]);
        if (cancelled) return;
        setAzienda(az);
        setSostanze(so);
        setPersone(pe);
        setAmbienti(am);
        setRows(ro);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Impossibile caricare l'azienda");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [aziendaId]);

  const sostanzaById = useMemo(() => new Map(sostanze.map((s) => [s.id, s])), [sostanze]);
  const personaById = useMemo(() => new Map(persone.map((p) => [p.id, p])), [persone]);
  const ambienteById = useMemo(() => new Map(ambienti.map((a) => [a.id, a])), [ambienti]);
  const senzaScheda = useMemo(
    () => sostanze.filter((s) => !rows.some((r) => r.sostanza_id === s.id)),
    [sostanze, rows],
  );

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const startNew = (sostanzaId = "") => {
    setEditingId(null);
    setMotivazione(null);
    setForm({ ...EMPTY_FORM, sostanza_id: sostanzaId });
  };

  const startEdit = (r: Esposizione) => {
    setEditingId(r.id);
    setMotivazione(null);
    setForm({
      sostanza_id: r.sostanza_id ?? "",
      persona_id: r.persona_id ?? "",
      ambiente_id: r.ambiente_id ?? "",
      proprieta_fisiche: r.proprieta_fisiche ?? "",
      quantita_classe: r.quantita_classe ?? "",
      tipologia_uso: r.tipologia_uso ?? "",
      tipologia_controllo: r.tipologia_controllo ?? "",
      tempo_esposizione: r.tempo_esposizione ?? "",
      distanza_classe: r.distanza_classe ?? "< 1 m",
      via_cutanea_applicabile: r.via_cutanea_applicabile,
      contatto_cutaneo: r.contatto_cutaneo ?? "Nessun contatto",
      note: r.note ?? "",
      ai_suggested: r.ai_suggested,
    });
  };

  const suggest = async () => {
    if (!form.sostanza_id) {
      toast.error("Seleziona prima il prodotto");
      return;
    }
    setSuggesting(true);
    try {
      const s = await apiCall<Suggestion>(`/api/v1/aziende/${aziendaId}/rischio-chimico/suggerisci`, {
        method: "POST",
        body: JSON.stringify({
          sostanza_id: form.sostanza_id,
          persona_id: form.persona_id || null,
          ambiente_id: form.ambiente_id || null,
        }),
      });
      setForm((f) => ({
        ...f,
        proprieta_fisiche: s.proprieta_fisiche,
        quantita_classe: s.quantita_classe,
        tipologia_uso: s.tipologia_uso,
        tipologia_controllo: s.tipologia_controllo,
        tempo_esposizione: s.tempo_esposizione,
        distanza_classe: s.distanza_classe,
        via_cutanea_applicabile: s.via_cutanea_applicabile,
        contatto_cutaneo: s.contatto_cutaneo,
        ai_suggested: true,
      }));
      setMotivazione(
        `${s.motivazione} (affidabilità ${Math.round(s.confidence * 100)}%)`,
      );
      toast.success("Proposta AI inserita: controllala prima di salvare");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Proposta AI non disponibile");
    } finally {
      setSuggesting(false);
    }
  };

  const save = async () => {
    if (!form.sostanza_id) {
      toast.error("Seleziona il prodotto");
      return;
    }
    setSaving(true);
    const body = {
      sostanza_id: form.sostanza_id,
      persona_id: form.persona_id || null,
      ambiente_id: form.ambiente_id || null,
      proprieta_fisiche: form.proprieta_fisiche || null,
      quantita_classe: form.quantita_classe || null,
      tipologia_uso: form.tipologia_uso || null,
      tipologia_controllo: form.tipologia_controllo || null,
      tempo_esposizione: form.tempo_esposizione || null,
      distanza_classe: form.distanza_classe || null,
      via_cutanea_applicabile: form.via_cutanea_applicabile,
      contatto_cutaneo: form.contatto_cutaneo || null,
      note: form.note || null,
      ai_suggested: form.ai_suggested,
      // Saving is the operator's review of whatever the AI proposed.
      human_reviewed: true,
    };
    try {
      if (editingId) {
        await apiCall(`/api/v1/aziende/${aziendaId}/rischio-chimico/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      } else {
        await apiCall(`/api/v1/aziende/${aziendaId}/rischio-chimico`, {
          method: "POST",
          body: JSON.stringify(body),
        });
      }
      toast.success("Scheda salvata");
      await reloadRows();
      startNew();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Salvataggio non riuscito");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await apiCall(`/api/v1/aziende/${aziendaId}/rischio-chimico/${id}`, { method: "DELETE" });
      if (editingId === id) startNew();
      await reloadRows();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Eliminazione non riuscita");
    }
  };

  const ambito = (r: Esposizione) => {
    if (r.persona_id) return personaById.get(r.persona_id)?.nominativo ?? "Lavoratore";
    if (r.ambiente_id) return `Ambiente: ${ambienteById.get(r.ambiente_id)?.nome ?? "—"}`;
    return "Tutti i lavoratori esposti";
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
          <Badge variant="secondary">Allegato Rischio Chimico</Badge>
          <span>Titolo IX Capo I D.Lgs. 81/2008 · MoVaRisCh</span>
        </div>
        <h1 className="mt-2 type-h1">Valutazione Rischio Chimico</h1>
        <p className="text-sm text-muted-foreground">
          {azienda?.ragione_sociale ?? (loading ? "Caricamento…" : "")}
        </p>
      </div>

      {!loading && sostanze.length === 0 && (
        <Card>
          <CardContent className="py-4 text-sm">
            Nessuna sostanza chimica registrata. Carica le schede di sicurezza
            dal{" "}
            <Link className="underline" href={`/survey/${aziendaId}`}>
              sopralluogo
            </Link>{" "}
            per iniziare.
          </CardContent>
        </Card>
      )}

      {senzaScheda.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Prodotti ancora da valutare ({senzaScheda.length})</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {senzaScheda.map((s) => (
              <Button key={s.id} variant="outline" size="sm" onClick={() => startNew(s.id)}>
                <FlaskConical className="mr-1.5 h-3.5 w-3.5" />
                {s.nome_prodotto}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {editingId ? "Modifica scheda di rischio" : "Nuova scheda di rischio"}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="sostanza">Sostanza / prodotto</Label>
              <Select
                id="sostanza"
                value={form.sostanza_id}
                onChange={(e) => set("sostanza_id", e.target.value)}
              >
                <option value="">— Seleziona —</option>
                {sostanze.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome_prodotto}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona">Lavoratore (facoltativo)</Label>
              <Select
                id="persona"
                value={form.persona_id}
                onChange={(e) => set("persona_id", e.target.value)}
              >
                <option value="">Tutti i lavoratori esposti</option>
                {persone.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nominativo}
                    {p.mansione ? ` · ${p.mansione}` : ""}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ambiente">Ambiente (facoltativo)</Label>
              <Select
                id="ambiente"
                value={form.ambiente_id}
                onChange={(e) => set("ambiente_id", e.target.value)}
              >
                <option value="">Tutti gli ambienti</option>
                {ambienti.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {form.sostanza_id && (
            <p className="text-xs text-muted-foreground">
              Frasi H:{" "}
              {(sostanzaById.get(form.sostanza_id)?.frasi_h ?? []).join(", ") || "nessuna"}
              {" · "}Stato:{" "}
              {sostanzaById.get(form.sostanza_id)?.stato_miscela ?? "non indicato"}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={suggest} disabled={suggesting || !form.sostanza_id}>
              <Sparkles className="mr-1.5 h-4 w-4" />
              {suggesting ? "Proposta in corso…" : "Proponi con AI"}
            </Button>
            {motivazione && (
              <p className="flex-1 text-xs text-muted-foreground">{motivazione}</p>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <OptionSelect id="proprieta" label="Proprietà chimico-fisiche" value={form.proprieta_fisiche}
              options={PROPRIETA} onChange={(v) => set("proprieta_fisiche", v)} />
            <OptionSelect id="quantita" label="Quantità in uso (giornaliera)" value={form.quantita_classe}
              options={QUANTITA} onChange={(v) => set("quantita_classe", v)} />
            <OptionSelect id="uso" label="Tipologia d'uso" value={form.tipologia_uso}
              options={USO} onChange={(v) => set("tipologia_uso", v)} />
            <OptionSelect id="controllo" label="Tipologia di controllo" value={form.tipologia_controllo}
              options={CONTROLLO} onChange={(v) => set("tipologia_controllo", v)} />
            <OptionSelect id="tempo" label="Tempo di esposizione" value={form.tempo_esposizione}
              options={TEMPO} onChange={(v) => set("tempo_esposizione", v)} />
            <OptionSelect id="distanza" label="Distanza dalla sorgente" value={form.distanza_classe}
              options={DISTANZA} onChange={(v) => set("distanza_classe", v)} />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.via_cutanea_applicabile}
                onChange={(e) => {
                  const on = e.target.checked;
                  setForm((f) => ({
                    ...f,
                    via_cutanea_applicabile: on,
                    contatto_cutaneo:
                      on && f.contatto_cutaneo === "Nessun contatto"
                        ? "Contatto accidentale"
                        : on
                          ? f.contatto_cutaneo
                          : "Nessun contatto",
                  }));
                }}
              />
              Valutare anche la via cutanea
            </label>
            {form.via_cutanea_applicabile && (
              <OptionSelect id="contatto" label="Livello di contatto cutaneo" value={form.contatto_cutaneo}
                options={CONTATTO} onChange={(v) => set("contatto_cutaneo", v)} />
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="note">Note</Label>
            <Textarea id="note" value={form.note} onChange={(e) => set("note", e.target.value)} rows={2} />
          </div>

          <div className="flex gap-2">
            <Button onClick={save} disabled={saving}>
              {saving ? "Salvataggio…" : editingId ? "Aggiorna scheda" : "Salva scheda"}
            </Button>
            {editingId && (
              <Button variant="ghost" onClick={() => startNew()}>
                Annulla
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Schede di rischio ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nessuna scheda salvata.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-3">Prodotto</th>
                    <th className="py-2 pr-3">Esposti</th>
                    <th className="py-2 pr-3">P</th>
                    <th className="py-2 pr-3">Rinal</th>
                    <th className="py-2 pr-3">Rcute</th>
                    <th className="py-2 pr-3">Rcum</th>
                    <th className="py-2 pr-3">Salute</th>
                    <th className="py-2 pr-3">Sicurezza</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="py-2 pr-3">
                        {sostanzaById.get(r.sostanza_id ?? "")?.nome_prodotto ?? "—"}
                        {r.is_cancerogeno && (
                          <Badge variant="destructive" className="ml-2">Cancerogeno</Badge>
                        )}
                        {r.ai_suggested && (
                          <Badge variant="secondary" className="ml-2">AI</Badge>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-muted-foreground">{ambito(r)}</td>
                      <td className="py-2 pr-3">{fmt(r.p_score)}</td>
                      <td className="py-2 pr-3">{fmt(r.rinal)}</td>
                      <td className="py-2 pr-3">{r.via_cutanea_applicabile ? fmt(r.rcute) : "—"}</td>
                      <td className="py-2 pr-3">{fmt(r.rcum)}</td>
                      <td className="py-2 pr-3">
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${levelClass(r.livello_salute)}`}>
                          {r.livello_salute ?? "Da completare"}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <span className={`rounded px-2 py-0.5 text-xs font-semibold ${levelClass(r.livello_sicurezza)}`}>
                          {r.livello_sicurezza ?? "Da completare"}
                        </span>
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => startEdit(r)} aria-label="Modifica">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => remove(r.id)} aria-label="Elimina">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
