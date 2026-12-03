"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Inbox, Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/", label: "Approval Queue", icon: Inbox, match: (p: string) => p === "/" || p.startsWith("/bids") },
  { href: "/profile", label: "Company Profile & Rules", short: "Profile", icon: Settings2, match: (p: string) => p.startsWith("/profile") },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex items-center gap-1 text-sm">
      {LINKS.map((l) => {
        const active = l.match(path);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={cn("inline-flex items-center gap-2 rounded-md px-3 py-1.5 font-medium transition-colors", active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            <l.icon className="size-4" aria-hidden />
            <span className={l.short ? "hidden sm:inline" : ""}>{l.label}</span>
            {l.short && <span className="sm:hidden">{l.short}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
