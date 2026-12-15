const BASE = process.env.EXPO_PUBLIC_BACKEND_URL;

export type Department = "keuken" | "bediening";

export type User = { id: string; email: string; company_id: string; company_name: string };
export type AuthResponse = { token: string; user: User };
export type StaffMember = {
  id: string;
  name: string;
  department: Department;
  created_at: string;
  completed: number;
  total: number;
  percent: number;
};
export type StaffItem = {
  id: string;
  title: string;
  order: number;
  signed_off: boolean;
  signed_at: string | null;
  signed_by: string | null;
};
export type StaffDetail = StaffMember & { items: StaffItem[] };
export type DeptStats = { staff_count: number; percent: number; completed_staff: number };
export type Overview = {
  company_name: string;
  total_staff: number;
  overall_percent: number;
  keuken: DeptStats;
  bediening: DeptStats;
};

export const DEPARTMENT_LABEL: Record<Department, string> = { keuken: "Keuken", bediening: "Bediening" };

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
