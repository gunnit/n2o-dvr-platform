"use client";

import {
  Building2,
  Calendar,
  ClipboardSignature,
  FileCheck,
  FileText,
  Globe,
  Mail,
  MapPin,
  Phone,
  Send,
} from "lucide-react";

import { DescriptionEditor } from "@/components/ai/description-editor";
import { FotoPresentazioneCard } from "@/components/aziende/foto-presentazione-card";
import {
  EmptyState,
  Eyebrow,
  InfoRow,
  Panel,
  PanelHeader,
  StatusPill,
} from "@/components/aziende/tabs/_shared";
import { formatScadenza, SCADENZA_TONE_CLASS } from "@/lib/ui/scadenza";
import { surveyStatusMeta } from "@/lib/ui/status-map";
import type { Azienda } from "@/types";

// The counts (persone, ambienti, rischi, documenti) are no longer shown here:
// the client page prints them once, in the figure strip under its header.
interface PanoramicaTabProps {
  azienda: Azienda;
  onDescriptionChange: (text: string) => Promise<void>;
}

const dateFmt = new Intl.DateTimeFormat("it-IT", {
  day: "2-digit",
  month: "long",
  year: "numeric",
});

const dateShort = new Intl.DateTimeFormat("it-IT", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const eurFmt = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatItalianDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateFmt.format(d);
}

function formatItalianDateShort(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateShort.format(d);
}

function sameSede(a: Azienda): boolean {
  return (
    !!a.sede_legale_via &&
    a.sede_legale_via === a.sede_operativa_via &&
    a.sede_legale_citta === a.sede_operativa_citta &&
    a.cap_legale === a.cap_operativa &&
    a.provincia_legale === a.provincia_operativa
  );
}

function fullAddress(
  via: string | null,
  cap: string | null,
  citta: string | null,
  provincia: string | null,
): { street: string; locality: string } {
  const street = via || "-";
  const localityParts = [
    cap,
    citta,
    provincia ? `(${provincia})` : null,
  ].filter(Boolean);
  return { street, locality: localityParts.join(" ") || "-" };
}

export default function PanoramicaTab({
  azienda,
  onDescriptionChange,
}: PanoramicaTabProps) {
  const statusMeta = surveyStatusMeta(azienda.survey_status);
  const scadenzaInfo = formatScadenza(azienda.data_scadenza_dvr);
  const firmaDate = formatItalianDate(azienda.firma_signed_at ?? null);
  const visuraDate = formatItalianDateShort(azienda.visura_uploaded_at ?? null);

  const hasContatti =
    !!azienda.pec ||
    !!azienda.email ||
    !!azienda.telefono ||
    !!azienda.sito_web;

  const sedeLegale = fullAddress(
    azienda.sede_legale_via,
    azienda.cap_legale,
    azienda.sede_legale_citta,
    azienda.provincia_legale,
  );
  const sedeOperativa = fullAddress(
    azienda.sede_operativa_via,
    azienda.cap_operativa,
    azienda.sede_operativa_citta,
    azienda.provincia_operativa,
  );
  const sediCoincidono = sameSede(azienda);

  const sitoHref = (() => {
    if (!azienda.sito_web) return null;
    return /^https?:\/\//i.test(azienda.sito_web)
      ? azienda.sito_web
      : `https://${azienda.sito_web}`;
  })();

  return (
    // `grid-cols-1`, not an implicit column: an implicit track is as wide as
    // its widest child wants to be, and one long unbreakable line (a panel
    // subtitle) held the whole page open at 587px on a 390px phone.
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      {/* Stato del DVR */}
      <Panel accent="navy">
        <PanelHeader
          icon={ClipboardSignature}
          title="Stato del DVR"
          accent="navy"
          action={<StatusPill className={statusMeta.badge}>{statusMeta.label}</StatusPill>}
        />
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Eyebrow>Firma</Eyebrow>
            {firmaDate ? (
              <div className="flex items-start gap-2">
                <FileCheck
                  className="mt-0.5 h-4 w-4 shrink-0 text-success"
                  strokeWidth={1.75}
                />
                <span className="text-sm leading-[1.4] text-foreground">
                  Firmato da{" "}
                  <span className="font-medium">
                    {azienda.firma_signed_by_name || "operatore"}
                  </span>
                  <span className="block text-13 text-muted-foreground tnum">
                    {firmaDate}
                  </span>
                </span>
              </div>
            ) : (
              <span className="text-sm leading-[1.4] text-muted-foreground">
                Non firmato
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <Eyebrow>Visura camerale</Eyebrow>
            {visuraDate ? (
              <span className="text-sm leading-[1.4] text-foreground">
                Caricata
                <span className="block text-13 text-muted-foreground tnum">
                  il {visuraDate}
                </span>
              </span>
            ) : (
              <span className="text-sm leading-[1.4] text-muted-foreground">
                Non caricata
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <Eyebrow>Scadenza DVR</Eyebrow>
            {scadenzaInfo ? (
              <div className="flex items-baseline gap-2">
                <Calendar
                  className={
                    "h-4 w-4 shrink-0 " + SCADENZA_TONE_CLASS[scadenzaInfo.tone]
                  }
                  strokeWidth={1.75}
                />
                <span
                  className={
                    "tnum text-sm font-medium leading-[1.4] " +
                    SCADENZA_TONE_CLASS[scadenzaInfo.tone]
                  }
                >
                  {scadenzaInfo.label}
                </span>
                <span className="text-13 text-muted-foreground tnum">
                  {scadenzaInfo.diffDays < 0
                    ? `${Math.abs(scadenzaInfo.diffDays)} giorni fa`
                    : scadenzaInfo.diffDays === 0
                      ? "oggi"
                      : `tra ${scadenzaInfo.diffDays} giorni`}
                </span>
              </div>
            ) : (
              <span className="text-sm leading-[1.4] text-muted-foreground">
                Nessuna scadenza impostata
              </span>
            )}
          </div>
        </div>
      </Panel>

      {/* Dati Azienda */}
      <Panel accent="navy">
        <PanelHeader icon={Building2} title="Dati Azienda" accent="navy" />
        <div className="grid gap-5 p-6 sm:grid-cols-2">
          <InfoRow
            label="Ragione Sociale"
            value={azienda.ragione_sociale}
            showWhenEmpty
          />
          <InfoRow label="Forma giuridica" value={azienda.forma_giuridica} />
          <InfoRow label="Partita IVA" value={azienda.partita_iva} tnum />
          <InfoRow
            label="Codice Fiscale"
            value={azienda.codice_fiscale}
            tnum
          />
          <InfoRow label="Codice ATECO" value={azienda.codice_ateco} tnum />
          <InfoRow label="REA" value={azienda.rea} tnum />
          <InfoRow
            label="Data costituzione"
            value={formatItalianDate(azienda.data_costituzione)}
            tnum
          />
          <InfoRow
            label="Capitale sociale"
            value={
              azienda.capitale_sociale != null
                ? eurFmt.format(azienda.capitale_sociale)
                : null
            }
            tnum
          />
          <InfoRow
            label="Dipendenti dichiarati"
            value={
              azienda.numero_dipendenti_dichiarati != null
                ? String(azienda.numero_dipendenti_dichiarati)
                : null
            }
            tnum
          />
          <InfoRow label="Attività" value={azienda.attivita} />
          <InfoRow label="Orario di lavoro" value={azienda.orario_lavoro} />
          <InfoRow
            label="Metratura totale"
            value={
              azienda.metratura_totale != null
                ? `${azienda.metratura_totale} mq`
                : null
            }
            tnum
          />
          <InfoRow
            label="Zona sismica"
            value={
              azienda.zona_sismica != null
                ? `Zona ${azienda.zona_sismica}`
                : null
            }
          />
        </div>
      </Panel>

      {/* Contatti */}
      <Panel accent="sky">
        <PanelHeader icon={Send} title="Contatti" accent="sky" />
        {hasContatti ? (
          // The tiles carry `min-w-0`: as grid items their default
          // `min-width: auto` sized the single mobile track to the min-content
          // of a nowrap email (360px inside a 309px box), so the panel's
          // `overflow-hidden` ate the right edge of every address. With the
          // floor removed the track fits and the `truncate` below does the
          // eliding it was always meant to.
          <div className="grid gap-4 p-6 sm:grid-cols-2">
            {azienda.pec && (
              <a
                href={`mailto:${azienda.pec}`}
                className="group flex min-w-0 items-start gap-2.5 rounded-md border border-border bg-white px-3 py-2.5 transition hover:border-category-sky/50 hover:bg-muted"
              >
                <Send
                  className="mt-0.5 h-4 w-4 shrink-0 text-category-sky"
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <span className="type-eyebrow">PEC</span>
                  <p className="truncate text-sm text-foreground group-hover:text-primary">
                    {azienda.pec}
                  </p>
                </div>
              </a>
            )}
            {azienda.email && (
              <a
                href={`mailto:${azienda.email}`}
                className="group flex min-w-0 items-start gap-2.5 rounded-md border border-border bg-white px-3 py-2.5 transition hover:border-category-sky/50 hover:bg-muted"
              >
                <Mail
                  className="mt-0.5 h-4 w-4 shrink-0 text-category-sky"
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <span className="type-eyebrow">Email</span>
                  <p className="truncate text-sm text-foreground group-hover:text-primary">
                    {azienda.email}
                  </p>
                </div>
              </a>
            )}
            {azienda.telefono && (
              <a
                href={`tel:${azienda.telefono.replace(/\s+/g, "")}`}
                className="group flex min-w-0 items-start gap-2.5 rounded-md border border-border bg-white px-3 py-2.5 transition hover:border-category-sky/50 hover:bg-muted"
              >
                <Phone
                  className="mt-0.5 h-4 w-4 shrink-0 text-category-sky"
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <span className="type-eyebrow">Telefono</span>
                  <p className="truncate tnum text-sm text-foreground group-hover:text-primary">
                    {azienda.telefono}
                  </p>
                </div>
              </a>
            )}
            {azienda.sito_web && sitoHref && (
              <a
                href={sitoHref}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex min-w-0 items-start gap-2.5 rounded-md border border-border bg-white px-3 py-2.5 transition hover:border-category-sky/50 hover:bg-muted"
              >
                <Globe
                  className="mt-0.5 h-4 w-4 shrink-0 text-category-sky"
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <span className="type-eyebrow">Sito web</span>
                  <p className="truncate text-sm text-foreground group-hover:text-primary">
                    {azienda.sito_web}
                  </p>
                </div>
              </a>
            )}
          </div>
        ) : (
          <EmptyState
            icon={Mail}
            title="Nessun contatto"
            body="Aggiungi PEC, email, telefono o sito web modificando l'anagrafica dell'azienda."
          />
        )}
      </Panel>

      {/* Sedi */}
      <Panel accent="emerald">
        <PanelHeader icon={MapPin} title="Sedi" accent="emerald" />
        <div className="space-y-5 p-6">
          <div>
            <Eyebrow>Sede legale</Eyebrow>
            <p className="mt-1 text-sm leading-[1.4] text-foreground">
              {sedeLegale.street}
            </p>
            <p className="text-13 text-muted-foreground tnum">
              {sedeLegale.locality}
            </p>
          </div>
          <div className="h-px bg-surface-highest" />
          <div>
            <Eyebrow>Sede operativa</Eyebrow>
            {sediCoincidono ? (
              <p className="mt-1 text-13 italic text-muted-foreground">
                Coincide con sede legale
              </p>
            ) : (
              <>
                <p className="mt-1 text-sm leading-[1.4] text-foreground">
                  {sedeOperativa.street}
                </p>
                <p className="text-13 text-muted-foreground tnum">
                  {sedeOperativa.locality}
                </p>
              </>
            )}
          </div>
        </div>
      </Panel>

      {/* Foto di presentazione (DVR) */}
      <div className="md:col-span-2">
        <FotoPresentazioneCard aziendaId={azienda.id} />
      </div>

      {/* Descrizione */}
      <div id="descrizione-attivita" className="scroll-mt-24 md:col-span-2">
        <Panel accent="violet">
          <PanelHeader icon={FileText} title="Descrizione" accent="violet" />
          <div className="space-y-6 p-6">
            <DescriptionEditor
              aziendaId={azienda.id}
              value={azienda.descrizione_attivita ?? ""}
              initialProvenance={
                azienda.descrizione_attivita ? "edited" : "none"
              }
              visuraUploadedAt={azienda.visura_uploaded_at ?? null}
              onChange={onDescriptionChange}
            />
            {azienda.contesto_territoriale && (
              <div>
                <Eyebrow>Contesto territoriale</Eyebrow>
                <p className="mt-2 text-sm leading-relaxed text-label">
                  {azienda.contesto_territoriale}
                </p>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
