import type { User } from "./types";

export const USERS: User[] = [
  {
    id: "u_maya",
    name: "Maya Chen",
    role: "assistant",
    title: "Underwriting Assistant",
    email: "mchen@tarnfield.example",
    initials: "MC",
    accent: "#B8572E",
    authority: null,
    blurb: "Prepares submissions, chases brokers for missing information, and keeps the queue moving.",
  },
  {
    id: "u_jordan",
    name: "Jordan Reyes",
    role: "underwriter",
    title: "Underwriter",
    email: "jreyes@tarnfield.example",
    initials: "JR",
    accent: "#1E4D3F",
    authority: "underwriter",
    blurb: "Property & general liability mid-market. Quotes, declines or refers within $20M TIV / $150k premium.",
  },
  {
    id: "u_priya",
    name: "Priya Nair",
    role: "senior",
    title: "Senior Underwriter",
    email: "pnair@tarnfield.example",
    initials: "PN",
    accent: "#5B3A8C",
    authority: "senior",
    blurb: "Referral desk for coastal wind, hospitality, loss-affected and new-venture risks up to $75M TIV.",
  },
  {
    id: "u_elena",
    name: "Elena Vasquez",
    role: "cuo",
    title: "Chief Underwriting Officer",
    email: "evasquez@tarnfield.example",
    initials: "EV",
    accent: "#1F3A5F",
    authority: "cuo",
    blurb: "Unlimited authority: large or complex risks, non-continental exposures and appetite exceptions.",
  },
  {
    id: "u_dana",
    name: "Dana Whitfield",
    role: "ops",
    title: "Head of Underwriting Operations",
    email: "dwhitfield@tarnfield.example",
    initials: "DW",
    accent: "#6B5B3E",
    authority: null,
    blurb: "Oversees the intake team and service levels across the broker channel.",
  },
  {
    id: "u_ruth",
    name: "Ruth Okafor",
    role: "compliance",
    title: "Compliance Lead",
    email: "rokafor@tarnfield.example",
    initials: "RO",
    accent: "#7A2E2E",
    authority: null,
    blurb: "Read-only access to every decision record, audit trail and override.",
  },
];

export const USER_BY_ID: Record<string, User> = Object.fromEntries(USERS.map((u) => [u.id, u]));

export function getUser(id: string | null | undefined): User | null {
  if (!id) return null;
  return USER_BY_ID[id] ?? null;
}

export const DEFAULT_USER_ID = "u_jordan";
