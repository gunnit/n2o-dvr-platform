"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { initialAziendaId } from "@/lib/azienda-selection";

/**
 * The selected client of a page that works on one client at a time
 * (Valutazioni, Documenti), kept in `?azienda=<id>`.
 *
 * The URL is the memory: a link from a client page arrives with the client
 * already chosen, and coming back from a valutazione finds the same client
 * instead of an empty picker. `useSearchParams` needs a Suspense boundary
 * above the caller for `next build`.
 */
export function useAziendaSelection(
  aziende: ReadonlyArray<{ id: string }>,
): readonly [string, (id: string) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  // The choice made on this visit. null until the user touches the picker,
  // so the link (or the single client) decides the starting value.
  const [picked, setPicked] = useState<string | null>(null);

  const selected = picked ?? initialAziendaId(params.get("azienda"), aziende);

  const select = useCallback(
    (id: string) => {
      setPicked(id);
      const next = new URLSearchParams(params.toString());
      if (id) next.set("azienda", id);
      else next.delete("azienda");
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  return [selected, select] as const;
}
