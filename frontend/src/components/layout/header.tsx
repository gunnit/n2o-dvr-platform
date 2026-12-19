"use client";

import Link from "next/link";
import { ChevronRight, Menu } from "lucide-react";
import { useNavDrawer } from "@/components/layout/nav-drawer";

export type Breadcrumb = {
  label: string;
  href?: string;
};

export function Header({
  breadcrumbs = [],
  actions,
}: {
  breadcrumbs?: Breadcrumb[];
  actions?: React.ReactNode;
}) {
  const { open, toggle } = useNavDrawer();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-white/90 px-4 text-13 backdrop-blur-xl sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={toggle}
        aria-label="Apri il menu"
        aria-expanded={open}
        className="-ml-1 shrink-0 rounded-md p-2 text-label transition-colors hover:bg-muted lg:hidden"
      >
        <Menu className="h-5 w-5" strokeWidth={2} />
      </button>

      <nav
        className="flex min-w-0 flex-1 items-center gap-2 text-muted-foreground"
        aria-label="Breadcrumb"
      >
        {breadcrumbs.length === 0 ? (
          <span className="font-medium text-foreground">Dashboard</span>
        ) : (
          breadcrumbs.map((crumb, i) => {
            const isLast = i === breadcrumbs.length - 1;
            return (
              <span key={`${crumb.label}-${i}`} className="flex items-center gap-2">
                {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" strokeWidth={2} />}
                {isLast ? (
                  <span className="truncate font-medium text-foreground">{crumb.label}</span>
                ) : crumb.href ? (
                  <Link
                    href={crumb.href}
                    className="truncate py-1.5 transition-colors hover:text-primary"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="truncate">{crumb.label}</span>
                )}
              </span>
            );
          })
        )}
      </nav>

      <div className="flex items-center gap-3">
        {actions}
      </div>
    </header>
  );
}
