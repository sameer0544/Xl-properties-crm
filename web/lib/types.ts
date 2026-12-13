export type Role = "admin" | "agent";

export const LEAD_STATUSES = [
  "new", "contacted", "qualified", "site_visit", "negotiation", "won", "lost",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STATUS_LABEL: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  site_visit: "Site visit",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
};

export type Profile = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: Role;
  is_field_staff: boolean;
  active: boolean;
  created_at: string;
};

export type Lead = {
  id: string;
  source: string;
  meta_leadgen_id: string | null;
  meta_form_id: string | null;
  meta_ad_name: string | null;
  meta_adset_name: string | null;
  meta_campaign_name: string | null;
  meta_platform: string | null;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  custom_fields: Record<string, string>;
  status: LeadStatus;
  assigned_to: string | null;
  assigned_at: string | null;
  notes: string | null;
  next_follow_up_at: string | null;
  lead_created_at: string;
  created_at: string;
};

export type LeadActivity = {
  id: string;
  lead_id: string;
  actor_id: string | null;
  type: "created" | "assigned" | "status_change" | "note" | "call" | "follow_up";
  detail: Record<string, unknown>;
  created_at: string;
};

export type LiveLocation = {
  user_id: string;
  session_id: string;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  recorded_at: string;
};
