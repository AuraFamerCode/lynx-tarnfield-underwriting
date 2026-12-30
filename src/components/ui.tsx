"use client";

import React, { useEffect } from "react";
import { X } from "lucide-react";
import type { User } from "@/lib/types";

export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export function Avatar({ user, size = 28, className }: { user: Pick<User, "initials" | "accent" | "name">; size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, backgroundColor: user.accent, fontSize: Math.max(9, size * 0.36) }}
      title={user.name}
    >
      {user.initials}
    </span>
  );
}

export type ChipTone = "neutral" | "forest" | "copper" | "emerald" | "amber" | "red" | "sky" | "violet" | "outline";

const chipTones: Record<ChipTone, string> = {
  neutral: "bg-stone-100 text-stone-700 border-stone-200",
  forest: "bg-forest-soft text-forest border-forest/20",
  copper: "bg-copper-soft text-copper border-copper/20",
  emerald: "bg-emerald-soft text-emerald border-emerald/20",
  amber: "bg-amber-soft text-amber border-amber/25",
  red: "bg-red-soft text-red border-red/20",
  sky: "bg-sky-soft text-sky border-sky/20",
  violet: "bg-violet-soft text-violet border-violet/20",
  outline: "bg-transparent text-ink-2 border-line-2",
};

export function Chip({ tone = "neutral", className, children }: { tone?: ChipTone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap", chipTones[tone], className)}>
      {children}
    </span>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-xl border border-line bg-surface shadow-[0_1px_2px_rgba(23,35,31,0.04)]", className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted", className)}>{children}</div>;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  wide,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-forest-deep/45 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div
        className={cn(
          "relative z-10 flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-2xl animate-fade-up sm:rounded-2xl",
          wide ? "sm:max-w-3xl" : "sm:max-w-xl"
        )}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="font-serif text-xl font-medium leading-tight text-ink">{title}</h2>
            {subtitle ? <div className="mt-1 text-[13px] text-muted">{subtitle}</div> : null}
          </div>
          <button onClick={onClose} className="focus-ring rounded-lg p-1.5 text-muted hover:bg-paper-2 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? <div className="border-t border-line bg-paper/60 px-6 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-block animate-spin-slow rounded-full border-2 border-current border-t-transparent", className)}
      style={{ width: size, height: size }}
    />
  );
}

export function EmptyState({ icon, title, detail, action }: { icon?: React.ReactNode; title: string; detail?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-2 bg-paper/50 px-6 py-12 text-center">
      {icon ? <div className="mb-3 text-muted">{icon}</div> : null}
      <div className="font-serif text-lg text-ink">{title}</div>
      {detail ? <div className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{detail}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" | "outline"; size?: "sm" | "md" | "lg" }) {
  const base =
    "focus-ring inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45";
  const variants: Record<string, string> = {
    primary: "bg-forest text-white hover:bg-forest-deep",
    secondary: "bg-paper-2 text-ink hover:bg-line",
    outline: "border border-line-2 bg-surface text-ink hover:border-forest/40 hover:bg-forest-soft/50",
    ghost: "text-ink-2 hover:bg-paper-2 hover:text-ink",
    danger: "bg-red text-white hover:bg-red/90",
  };
  const sizes: Record<string, string> = {
    sm: "px-2.5 py-1.5 text-[12px]",
    md: "px-3.5 py-2 text-[13px]",
    lg: "px-4 py-2.5 text-[14px]",
  };
  return (
    <button className={cn(base, variants[variant], sizes[size], className)} {...rest}>
      {children}
    </button>
  );
}
