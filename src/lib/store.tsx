"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import seedJson from "@/data/seed.json";
import { AUTHORITY_LABEL, AUTHORITY_ORDER, roleAuthority, roleCanDecide } from "./appetite";
import { appendChained, newId } from "./hash";
import type {
  BrokerEmail,
  Decision,
  DecisionOutcome,
  Followup,
  Recommendation,
  Submission,
  Toast,
  User,
} from "./types";
import { USER_BY_ID } from "./users";

const STORAGE_KEY = "lynx.desk.v1";
const STATE_VERSION = 1;

type PersistedState = {
  version: number;
  currentUserId: string | null;
  submissions: Submission[];
};

type DecisionInput = {
  outcome: DecisionOutcome;
  rationale: string;
  conditions: string[];
  quotedPremium?: number | null;
};

type AppContextValue = {
  hydrated: boolean;
  submissions: Submission[];
  currentUser: User | null;
  toasts: Toast[];
  setCurrentUser: (id: string | null) => void;
  resetDemo: () => void;
  addSubmission: (submission: Submission) => void;
  updateSubmission: (id: string, updater: (s: Submission) => Submission) => void;
  recordDecision: (submissionId: string, input: DecisionInput) => Promise<Decision>;
  sendFollowup: (submissionId: string, draft: { subject: string; body: string }) => Promise<void>;
  setBrokerEmail: (submissionId: string, decisionId: string, email: BrokerEmail) => void;
  sendBrokerEmail: (submissionId: string, decisionId: string) => Promise<void>;
  toast: (kind: Toast["kind"], title: string, detail?: string) => void;
  dismissToast: (id: string) => void;
};

const AppContext = createContext<AppContextValue | null>(null);

function seedSubmissions(): Submission[] {
  const raw = seedJson as unknown as { submissions: Submission[] };
  return Array.isArray(raw.submissions) ? raw.submissions : [];
}

function loadPersisted(): PersistedState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedState;
    if (!parsed || parsed.version !== STATE_VERSION || !Array.isArray(parsed.submissions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const ref = useRef<{ submissions: Submission[]; currentUserId: string | null }>({ submissions: [], currentUserId: null });

  const commit = useCallback((next: { submissions: Submission[]; currentUserId: string | null }) => {
    ref.current = next;
    setSubmissions(next.submissions);
    setCurrentUserId(next.currentUserId);
    try {
      const payload: PersistedState = { version: STATE_VERSION, currentUserId: next.currentUserId, submissions: next.submissions };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // storage full or unavailable — app still works in memory
    }
  }, []);

  useEffect(() => {
    const persisted = loadPersisted();
    if (persisted) {
      commit({ submissions: persisted.submissions, currentUserId: persisted.currentUserId });
    } else {
      commit({ submissions: seedSubmissions(), currentUserId: null });
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toast = useCallback((kind: Toast["kind"], title: string, detail?: string) => {
    const id = newId("toast");
    setToasts((t) => [...t, { id, kind, title, detail }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200);
  }, []);

  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const setCurrentUser = useCallback(
    (id: string | null) => {
      commit({ submissions: ref.current.submissions, currentUserId: id });
    },
    [commit]
  );

  const resetDemo = useCallback(() => {
    commit({ submissions: seedSubmissions(), currentUserId: ref.current.currentUserId });
    toast("info", "Demo data reset", "All sample submissions are back to their original state.");
  }, [commit, toast]);

  const addSubmission = useCallback(
    (submission: Submission) => {
      const rest = ref.current.submissions.filter((s) => s.id !== submission.id && s.ref !== submission.ref);
      commit({ submissions: [submission, ...rest], currentUserId: ref.current.currentUserId });
    },
    [commit]
  );

  const updateSubmission = useCallback(
    (id: string, updater: (s: Submission) => Submission) => {
      const next = ref.current.submissions.map((s) => (s.id === id ? updater(s) : s));
      commit({ submissions: next, currentUserId: ref.current.currentUserId });
    },
    [commit]
  );

  const recordDecision = useCallback(
    async (submissionId: string, input: DecisionInput): Promise<Decision> => {
      const user = ref.current.currentUserId ? USER_BY_ID[ref.current.currentUserId] : null;
      if (!user) throw new Error("Not signed in");
      if (!roleCanDecide(user.role)) throw new Error("This persona prepares submissions but does not make decisions. Switch to an underwriter.");
      const submission = ref.current.submissions.find((s) => s.id === submissionId);
      if (!submission) throw new Error("Submission not found");
      const rec = submission.recommendation;
      if (!rec) throw new Error("The first read has not been prepared yet");
      const userAuth = roleAuthority(user.role);
      if (!userAuth) throw new Error("No decision authority");
      if (!input.rationale.trim() || input.rationale.trim().length < 12) throw new Error("Please record your rationale (at least a short sentence).");

      // Quoting a first-read decline is an appetite exception and requires senior authority.
      const isDeclineOverride = input.outcome === "quote" && rec.merits === "decline";
      const requiredAuthority = isDeclineOverride ? "senior" : rec.authority;
      // Referring is always within an underwriter's authority; quoting/declining needs the file's required authority.
      const withinAuthority = input.outcome === "refer" || AUTHORITY_ORDER[userAuth] >= AUTHORITY_ORDER[requiredAuthority];
      if (!withinAuthority) {
        throw new Error(`This file requires ${AUTHORITY_LABEL[requiredAuthority]} authority for that decision. You can refer it instead.`);
      }
      const agreed =
        (input.outcome === "refer" && rec.outcome === "refer") ||
        (!!rec.expectedIfAccepted && input.outcome === rec.expectedIfAccepted && withinAuthority);

      let referredToRole: Decision["referredToRole"];
      if (input.outcome === "refer") {
        const target =
          AUTHORITY_ORDER[requiredAuthority] > AUTHORITY_ORDER[userAuth]
            ? requiredAuthority
            : userAuth === "underwriter"
              ? "senior"
              : "cuo";
        referredToRole = target === "cuo" ? "cuo" : "senior";
      }
      const nowIso = new Date().toISOString();
      const decision: Decision = {
        id: newId("dec"),
        outcome: input.outcome,
        rationale: input.rationale.trim(),
        conditions: input.conditions.map((c) => c.trim()).filter(Boolean),
        decidedById: user.id,
        decidedByName: user.name,
        decidedByRole: user.role,
        decidedByTitle: user.title,
        decidedAt: nowIso,
        userAuthority: userAuth,
        requiredAuthority,
        withinAuthority,
        agreedWithRecommendation: agreed,
        recommendationOutcome: rec.outcome,
        override: !agreed,
        referredToRole,
        quotedPremium: input.outcome === "quote" ? input.quotedPremium ?? null : null,
      };

      let events = await appendChained(submission.events, {
        id: newId("evt"),
        at: nowIso,
        actor: { kind: "human", name: user.name, role: user.title, userId: user.id },
        action: "decision.recorded",
        summary: `Decision recorded: ${input.outcome.toUpperCase()} — ${agreed ? "agreed with first read" : "override of first read"}`,
        detail: decision.rationale,
        meta: {
          decisionId: decision.id,
          outcome: input.outcome,
          recommendationOutcome: rec.outcome,
          agreement: agreed ? "agreed" : "override",
          authorityRequired: requiredAuthority,
          authorityHeld: userAuth,
          withinAuthority,
          conditions: decision.conditions,
          quotedPremium: decision.quotedPremium ?? null,
          referredToRole: referredToRole ?? null,
        },
      });

      let assigneeId = user.id;
      if (input.outcome === "refer" && referredToRole) {
        assigneeId = referredToRole === "cuo" ? "u_elena" : "u_priya";
        events = await appendChained(events, {
          id: newId("evt"),
          at: new Date(Date.now() + 500).toISOString(),
          actor: { kind: "system", name: "Underwriting Desk" },
          action: "referral.assigned",
          summary: `Referred to ${USER_BY_ID[assigneeId].name}, ${USER_BY_ID[assigneeId].title}`,
          meta: { referredToId: assigneeId, authority: referredToRole },
        });
      }

      const updated: Submission = {
        ...submission,
        status: input.outcome === "refer" ? "referred" : "decided",
        assigneeId,
        decisions: [...submission.decisions, decision],
        events,
      };
      const next = ref.current.submissions.map((s) => (s.id === submissionId ? updated : s));
      commit({ submissions: next, currentUserId: ref.current.currentUserId });
      return decision;
    },
    [commit]
  );

  const sendFollowup = useCallback(
    async (submissionId: string, draft: { subject: string; body: string }) => {
      const user = ref.current.currentUserId ? USER_BY_ID[ref.current.currentUserId] : null;
      if (!user) throw new Error("Not signed in");
      const submission = ref.current.submissions.find((s) => s.id === submissionId);
      if (!submission?.followup) throw new Error("No follow-up draft");
      const nowIso = new Date().toISOString();
      const followup: Followup = {
        ...submission.followup,
        subject: draft.subject,
        body: draft.body,
        status: "sent",
        sentAt: nowIso,
        sentBy: user.name,
      };
      let events = await appendChained(submission.events, {
        id: newId("evt"),
        at: nowIso,
        actor: { kind: "human", name: user.name, role: user.title, userId: user.id },
        action: "followup.sent",
        summary: `Information request sent to ${submission.broker.contactName} (${submission.broker.agency}) — ${followup.items.length} item(s)`,
        detail: followup.subject,
        meta: { items: followup.items, followupId: followup.id },
      });
      // The broker's reply will be logged as an inbound event when it arrives (stand-in for email capture).
      const updated: Submission = { ...submission, followup, status: "needs_info", assigneeId: user.id, events };
      commit({ submissions: ref.current.submissions.map((s) => (s.id === submissionId ? updated : s)), currentUserId: ref.current.currentUserId });
    },
    [commit]
  );

  const setBrokerEmail = useCallback(
    (submissionId: string, decisionId: string, email: BrokerEmail) => {
      const next = ref.current.submissions.map((s) => {
        if (s.id !== submissionId) return s;
        return {
          ...s,
          decisions: s.decisions.map((d) => (d.id === decisionId ? { ...d, brokerEmail: email } : d)),
        };
      });
      commit({ submissions: next, currentUserId: ref.current.currentUserId });
    },
    [commit]
  );

  const sendBrokerEmail = useCallback(
    async (submissionId: string, decisionId: string) => {
      const user = ref.current.currentUserId ? USER_BY_ID[ref.current.currentUserId] : null;
      if (!user) throw new Error("Not signed in");
      const submission = ref.current.submissions.find((s) => s.id === submissionId);
      const decision = submission?.decisions.find((d) => d.id === decisionId);
      if (!submission || !decision?.brokerEmail) throw new Error("No broker email draft");
      const nowIso = new Date().toISOString();
      let events = await appendChained(submission.events, {
        id: newId("evt"),
        at: nowIso,
        actor: { kind: "human", name: user.name, role: user.title, userId: user.id },
        action: "broker.email_sent",
        summary: `Broker response sent to ${submission.broker.contactName} (${submission.broker.agency})`,
        detail: decision.brokerEmail.subject,
        meta: { decisionId, outcome: decision.outcome },
      });
      const updated: Submission = {
        ...submission,
        events,
        decisions: submission.decisions.map((d) =>
          d.id === decisionId && d.brokerEmail ? { ...d, brokerEmail: { ...d.brokerEmail, status: "sent", sentAt: nowIso } } : d
        ),
      };
      commit({ submissions: ref.current.submissions.map((s) => (s.id === submissionId ? updated : s)), currentUserId: ref.current.currentUserId });
    },
    [commit]
  );

  const currentUser = currentUserId ? USER_BY_ID[currentUserId] ?? null : null;

  const value = useMemo<AppContextValue>(
    () => ({
      hydrated,
      submissions,
      currentUser,
      toasts,
      setCurrentUser,
      resetDemo,
      addSubmission,
      updateSubmission,
      recordDecision,
      sendFollowup,
      setBrokerEmail,
      sendBrokerEmail,
      toast,
      dismissToast,
    }),
    [hydrated, submissions, currentUser, toasts, setCurrentUser, resetDemo, addSubmission, updateSubmission, recordDecision, sendFollowup, setBrokerEmail, sendBrokerEmail, toast, dismissToast]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export type { Recommendation, DecisionOutcome, DecisionInput };
