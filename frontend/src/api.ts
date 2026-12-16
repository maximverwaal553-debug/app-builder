const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export type Role = "owner" | "manager";
export type User = { id: string; email: string; company_id: string; company_name: string; role: Role; name: string };
export type Member = { id: string; name: string; email: string; role: Role; created_at: string };
export type Team = { invite_code: string; members: Member[] };
export type AuthResponse = { token: string; user: User };
export type Department = {
  id: string;
  name: string;
  note: string;
  icon: string;
  color: number;
  order: number;
  item_count: number;
  staff_count: number;
  has_standard: boolean;
};
export type ChecklistItem = { id: string; department_id: string; title: string; order: number };
export type StaffMember = {
  id: string;
  name: string;
  department_id: string;
  created_at: string;
  completed: number;
  total: number;
  percent: number;
  completed_at: string | null;
};
export type StaffItem = {
  id: string;
  title: string;
  order: number;
  signed_off: boolean;
  signed_at: string | null;
  signed_by: string | null;
  signed_by_name: string | null;
  note: string | null;
};
export type StaffDetail = StaffMember & { department: Department; items: StaffItem[] };
export type DeptStats = {
  id: string;
  name: string;
  icon: string;
  color: number;
  staff_count: number;
  item_count: number;
  percent: number;
  completed_staff: number;
};
export type Overview = { company_name: string; total_staff: number; overall_percent: number; departments: DeptStats[] };
export type ReminderSettings = {
  enabled: boolean;
  frequency: "daily" | "weekly";
  weekday: number; // 0 = maandag
  time: string; // "HH:MM"
  timezone: string;
};
export type Settings = {
  company_name: string;
  email: string;
  name: string;
  role: Role;
  background_url: string | null;
  managers_manage_staff: boolean;
  logo_url: string | null;
  reminders: ReminderSettings;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}
export function getAuthToken() {
  return authToken;
}
export const BACKEND_URL = BASE;

// Authenticated file URL (token in query: expo-image on web renders an <img> that cannot send headers).
export function fileUrl(path: string) {
  return `${BASE}${path}?auth=${encodeURIComponent(authToken ?? "")}`;
}
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const sentToken = authToken;
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(sentToken ? { Authorization: `Bearer ${sentToken}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("Geen verbinding. Controleer je internet en probeer opnieuw.", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && sentToken && sentToken === authToken) onUnauthorized?.();
    const detail = data?.detail;
    const msg =
      typeof detail === "string"
        ? detail
        : res.status === 422
          ? "Controleer de ingevulde gegevens."
          : "Er ging iets mis. Probeer het opnieuw.";
    throw new ApiError(msg, res.status);
  }
  return data as T;
}
