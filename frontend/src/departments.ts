import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { api, Department, Settings } from "@/src/api";
import { useAuth } from "@/src/auth";

export function useDepartments() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["departments"], queryFn: () => api<Department[]>("/departments"), enabled: !!user });
  const byId = useMemo(() => Object.fromEntries((q.data ?? []).map((d) => [d.id, d])), [q.data]);
  return { ...q, departments: q.data ?? [], byId };
}

export function useSettings() {
  const { user } = useAuth();
  return useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/settings"), enabled: !!user, staleTime: 5 * 60 * 1000 });
}

export const DEPT_ICON_CHOICES = [
  "chef-hat",
  "concierge-bell",
  "wine",
  "beer",
  "coffee",
  "glass-water",
  "soup",
  "pizza",
  "croissant",
  "cake-slice",
  "ice-cream-cone",
  "spray-can",
  "sparkles",
  "clipboard-list",
  "briefcase",
  "users",
] as const;
