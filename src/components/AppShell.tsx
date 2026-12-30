"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronUp,
  FilePlus2,
  Inbox,
  Info,
  LogOut,
  RotateCcw,
  ScrollText,
  X,
  XCircle,
} from "lucide-react";
import { useApp } from "@/lib/store";
import { Avatar, cn } from "./ui";
import { LynxMark } from "./LoginView";

function useQueueCount() {
  const { submissions, currentUser } = useApp();
  return useMemo(() => {
    if (!currentUser) return 0;
    if (currentUser.role === "assistant" || currentUser.role === "ops") {
      return submissions.filter((s) => s.status === "new" || (s.status === "needs_info" && s.followup?.status === "draft")).length;
    }
    if (["underwriter", "senior", "cuo"].includes(currentUser.role)) {
      return submissions.filter((s) => (s.status === "ready" || s.status === "referred") && s.assigneeId === currentUser.id).length;
    }
    return 0;
  }, [submissions, currentUser]);
}

const NAV = [
  { href: "/queue", label: "Queue", icon: Inbox, key: "queue" },
  { href: "/intake", label: "New submission", icon: FilePlus2, key: "intake" },
  { href: "/insights", label: "Insights", icon: BarChart3, key: "insights" },
  { href: "/appetite", label: "Appetite guide", icon: BookOpen, key: "appetite" },
  { href: "/audit", label: "Decision register", icon: ScrollText, key: "audit" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { hydrated, currentUser, setCurrentUser, resetDemo, toasts, dismissToast } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const queueCount = useQueueCount();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (hydrated && !currentUser) router.replace("/");
  }, [hydrated, currentUser, router]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (!hydrated || !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex items-center gap-3 text-muted">
          <LynxMark size={26} />
          <span className="text-[13px]">Opening the desk…</span>
        </div>
      </div>
    );
  }

  const canIntake = ["assistant", "ops", "underwriter", "senior", "cuo"].includes(currentUser.role);

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* Sidebar (desktop) */}
      <aside className="print-hidden fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col bg-forest-deep text-paper lg:flex">
        <div className="px-5 pb-5 pt-6">
          <Link href="/queue" className="focus-ring flex items-center gap-2.5 rounded-lg">
            <LynxMark size={28} />
            <div>
              <div className="text-[15px] font-semibold leading-4 tracking-tight text-white">Lynx</div>
              <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-paper/50">Underwriting Desk</div>
            </div>
          </Link>
          <div className="mt-5 rounded-lg border border-paper/10 bg-paper/[0.04] px-3 py-2">
            <div className="text-[9.5px] uppercase tracking-[0.14em] text-paper/40">Client workspace</div>
            <div className="mt-0.5 text-[12.5px] font-medium text-paper/90">Tarnfield Commercial</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-2">
          <div className="px-2 pb-2 text-[9.5px] font-semibold uppercase tracking-[0.15em] text-paper/35">Desk</div>
          <div className="space-y-0.5">
            {NAV.map((item) => {
              if (item.key === "intake" && !canIntake) return null;
              const active = pathname === item.href || (item.href !== "/queue" && pathname.startsWith(item.href));
              const Icon = item.icon;
              const showBadge = item.key === "queue" && queueCount > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "focus-ring group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors",
                    active ? "bg-paper/[0.11] font-medium text-white" : "text-paper/60 hover:bg-paper/[0.06] hover:text-paper/90"
                  )}
                >
                  {active ? <span className="absolute -left-3 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r bg-copper" /> : null}
                  <Icon size={16} className={active ? "text-copper-soft" : "text-paper/45 group-hover:text-paper/70"} />
                  <span className="flex-1">{item.label}</span>
                  {showBadge ? (
                    <span className="rounded-full bg-copper px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">{queueCount}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>

          <div className="mt-8 rounded-lg border border-paper/10 px-3 py-3">
            <div className="text-[9.5px] uppercase tracking-[0.14em] text-paper/40">Your desk</div>
            <div className="mt-1 text-[12px] leading-snug text-paper/75">{currentUser.blurb}</div>
          </div>
        </nav>

        <div className="border-t border-paper/10 p-3">
          <div className="relative" ref={menuRef}>
            {menuOpen ? (
              <div className="absolute bottom-[calc(100%+8px)] left-0 right-0 overflow-hidden rounded-xl border border-line bg-surface py-1 text-ink shadow-xl animate-fade-up">
                <Link
                  href="/?switch=1"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-[13px] hover:bg-paper"
                >
                  <ArrowLeftRight size={14} className="text-muted" /> Switch persona
                </Link>
                <button
                  onClick={() => {
                    resetDemo();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-paper"
                >
                  <RotateCcw size={14} className="text-muted" /> Reset demo data
                </button>
                <div className="my-1 border-t border-line" />
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setCurrentUser(null);
                    router.push("/");
                  }}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-paper"
                >
                  <LogOut size={14} className="text-muted" /> Sign out
                </button>
              </div>
            ) : null}
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="focus-ring flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition-colors hover:bg-paper/[0.07]"
            >
              <Avatar user={currentUser} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-medium text-white">{currentUser.name}</div>
                <div className="truncate text-[10.5px] text-paper/50">{currentUser.title}</div>
              </div>
              <ChevronUp size={14} className={cn("text-paper/45 transition-transform", menuOpen ? "rotate-180" : "")} />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="print-hidden sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <Link href="/queue" className="flex items-center gap-2">
          <LynxMark size={24} />
          <span className="text-[14px] font-semibold">Lynx</span>
        </Link>
        <nav className="flex items-center gap-1">
          {NAV.filter((n) => n.key !== "intake" || canIntake).map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link key={item.href} href={item.href} className={cn("focus-ring rounded-lg p-2", active ? "bg-forest text-white" : "text-muted hover:bg-paper-2")} title={item.label}>
                <Icon size={16} />
              </Link>
            );
          })}
          <Link href="/?switch=1" className="focus-ring ml-1 rounded-lg p-1" title="Switch persona">
            <Avatar user={currentUser} size={26} />
          </Link>
        </nav>
      </div>

      <main className="lg:pl-[236px]">
        <div className="mx-auto w-full max-w-[1520px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</div>
      </main>

      {/* Toasts */}
      <div className="print-hidden fixed bottom-5 right-5 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-lg animate-fade-up">
            {t.kind === "success" ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald" /> : t.kind === "error" ? <XCircle size={17} className="mt-0.5 shrink-0 text-red" /> : <Info size={17} className="mt-0.5 shrink-0 text-sky" />}
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-ink">{t.title}</div>
              {t.detail ? <div className="mt-0.5 text-[12px] leading-snug text-muted">{t.detail}</div> : null}
            </div>
            <button onClick={() => dismissToast(t.id)} className="text-muted hover:text-ink" aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
