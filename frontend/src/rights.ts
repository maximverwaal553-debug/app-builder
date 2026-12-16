import { useAuth } from "@/src/auth";
import { useSettings } from "@/src/departments";

export const OWNER_ONLY_TASKS = "Alleen de hoofdgebruiker kan taken en afdelingen wijzigen.";
export const OWNER_ONLY_STAFF = "Alleen de hoofdgebruiker kan medewerkers beheren.";

/** What the logged-in person may do. The backend enforces the same rules (403). */
export function useRights() {
  const { user } = useAuth();
  const settings = useSettings();
  const isOwner = user?.role === "owner";
  return { isOwner, canEditTasks: isOwner, canManageStaff: isOwner || !!settings.data?.managers_manage_staff };
}
