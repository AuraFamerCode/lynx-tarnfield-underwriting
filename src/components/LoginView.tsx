"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, FileSearch, ShieldCheck, Scale, Lock } from "lucide-react";
import { useApp } from "@/lib/store";
import { USERS } from "@/lib/users";
import { Avatar, Chip, cn } from "./ui";
import type { User } from "@/lib/types";

function LynxMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#B4532A" />
      <path d="M6.5 17.5c2.4-4.4 5.6-6.4 9.5-6.4s7.1 2 9.5 6.4c-2.4 3.6-5.6 5.4-9.5 5.4s-7.1-1.8-9.5-5.4Z" fill="#F4F2EC" />
      <circle cx="16" cy="17.4" r="2.6" fill="#122B24" />
      <path d="M7 9.5 10.2 6l2.6 3.9M25 9.5 21.8 6l-2.6 3.9" stroke="#F4F2EC" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PersonaCard({ user, onPick }: { user: User; onPick: () => void }) {
  return (
    <button
      onClick={onPick}
      className="focus-ring group flex w-full items-start gap-3.5 rounded-xl border border-line bg-surface px-4 py-3.5 text-left transition-all hover:-translate-y-[1px] hover:border-forest/35 hover:shadow-[0_8px_22px_-14px_rgba(23,35,31,0.35)]"
    >
      <Avatar user={user} size={38} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-semibold text-ink">{user.name}</span>
          <span className="text-[12px] text-muted">{user.title}</span>
        </div>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-2">{user.blurb}</p>
      </div>
      <ArrowRight size={16} className="mt-2 shrink-0 text-line-2 transition-all group-hover:translate-x-0.5 group-hover:text-forest" />
    </button>
  );
}

export function LoginView() {
  const { hydrated, currentUser, setCurrentUser } = useApp();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("switch") === "1") {
      setSwitching(true);
    }
  }, []);

  useEffect(() => {
    if (hydrated && currentUser && !switching) {
      router.replace("/queue");
    }
  }, [hydrated, currentUser, switching, router]);

  const pick = (id: string) => {
    setCurrentUser(id);
    router.push("/queue");
  };

  const underwriters = USERS.filter((u) => ["underwriter", "senior", "cuo"].includes(u.role));
  const operations = USERS.filter((u) => ["assistant", "ops"].includes(u.role));
  const oversight = USERS.filter((u) => u.role === "compliance");

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[minmax(420px,44%)_1fr]">
      {/* Left — brand panel */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-forest-deep px-8 py-10 text-paper lg:px-12 lg:py-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{ backgroundImage: "radial-gradient(circle at 20% 10%, #fff 0, transparent 42%), radial-gradient(circle at 90% 80%, #b4532a 0, transparent 45%)" }}
        />
        <div className="relative">
          <div className="flex items-center gap-3">
            <LynxMark size={30} />
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-white">Lynx</div>
              <div className="text-[10.5px] uppercase tracking-[0.16em] text-paper/55">Tarnfield Underwriting Desk</div>
            </div>
          </div>

          <div className="mt-16 max-w-md lg:mt-24">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-copper-soft/70">Commercial intake & triage</div>
            <h1 className="mt-3 font-serif text-[38px] font-normal leading-[1.08] tracking-[-0.01em] text-white lg:text-[44px]">
              Agents do the first read. Your underwriters make the call.
            </h1>
            <p className="mt-5 text-[14.5px] leading-relaxed text-paper/75">
              Lynx reads every broker submission, checks it against Tarnfield&rsquo;s appetite guide, and prepares the file — with every fact traced to its
              source and every decision recorded.
            </p>
          </div>

          <div className="mt-12 space-y-4 lg:mt-16">
            {[
              { icon: <FileSearch size={16} />, title: "Read on arrival", detail: "Application, schedule of values, loss runs and financials extracted with citations." },
              { icon: <Scale size={16} />, title: "Appetite Guide v3.2, applied rule by rule", detail: "Recommendation derived from policy rules — not a black box." },
              { icon: <ShieldCheck size={16} />, title: "Every decision on the record", detail: "Information used, recommendation, who decided, and why — hash-chained." },
            ].map((f) => (
              <div key={f.title} className="flex gap-3.5">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-paper/15 bg-paper/5 text-copper-soft">{f.icon}</div>
                <div>
                  <div className="text-[13px] font-medium text-white">{f.title}</div>
                  <div className="text-[12.5px] leading-relaxed text-paper/60">{f.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative mt-12 flex items-center gap-2 text-[11.5px] text-paper/45">
          <Lock size={12} />
          Demonstration environment · All submissions, brokers and insureds are fictional
        </div>
      </div>

      {/* Right — persona picker */}
      <div className="flex flex-col justify-center bg-paper px-6 py-10 lg:px-14 lg:py-12">
        <div className="mx-auto w-full max-w-[560px]">
          {currentUser && switching ? (
            <div className="mb-6 flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
              <span className="text-ink-2">
                Currently signed in as <strong className="text-ink">{currentUser.name}</strong>
              </span>
              <button onClick={() => pick(currentUser.id)} className="focus-ring font-medium text-forest hover:underline">
                Continue as {currentUser.name.split(" ")[0]}
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-copper">
            <Eye size={13} /> Demo single sign-on
          </div>
          <h2 className="mt-2 font-serif text-[30px] leading-tight text-ink">Choose a seat at the desk</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
            Each persona sees what their role sees. Switch seats at any time from the user menu — the same submission follows the work.
          </p>

          <div className="mt-8 space-y-7">
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <div className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">Underwriters — make the decision</div>
                <Chip tone="outline">Quote · Decline · Refer</Chip>
              </div>
              <div className="space-y-2.5">
                {underwriters.map((u) => (
                  <PersonaCard key={u.id} user={u} onPick={() => pick(u.id)} />
                ))}
              </div>
            </section>

            <section>
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">Intake & operations — prepare the file</div>
              <div className="space-y-2.5">
                {operations.map((u) => (
                  <PersonaCard key={u.id} user={u} onPick={() => pick(u.id)} />
                ))}
              </div>
            </section>

            <section>
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">Oversight — read-only record</div>
              <div className="space-y-2.5">
                {oversight.map((u) => (
                  <PersonaCard key={u.id} user={u} onPick={() => pick(u.id)} />
                ))}
              </div>
            </section>
          </div>

          <div className="mt-8 text-[11.5px] leading-relaxed text-muted">
            Underwriter authority extends to $20M TIV / $150k indicated premium. Senior Underwriters decide risk referrals up to $75M / $500k. The CUO holds
            unlimited authority. Assistants and Compliance do not record decisions.
          </div>
        </div>
      </div>
    </div>
  );
}

export { LynxMark, PersonaCard };
