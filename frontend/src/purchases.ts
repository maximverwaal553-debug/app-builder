import { api } from "@/src/api";
import type { PlanInfo } from "@/src/components/limit-sheet";

/**
 * One place for in-app purchases. Not connected yet: App Store / Google Play via RevenueCat will be plugged in here.
 * Later flow: configure RevenueCat with appUserID = company id, purchase the store product, then call
 * POST /api/plan/verify so the backend checks the purchase server-side and stores the plan on the company.
 */
export const PURCHASES_AVAILABLE = false;
export const PURCHASES_UNAVAILABLE_MESSAGE = "Upgraden via de App Store en Google Play komt binnenkort beschikbaar.";

export type PurchaseResult = { status: "unavailable"; message: string } | { status: "ok"; plan: PlanInfo };

export async function purchaseProduct(_productId: string): Promise<PurchaseResult> {
  if (!PURCHASES_AVAILABLE) return { status: "unavailable", message: PURCHASES_UNAVAILABLE_MESSAGE };
  return { status: "ok", plan: await api<PlanInfo>("/plan/verify", { method: "POST" }) };
}

export async function restorePurchases(): Promise<PurchaseResult> {
  if (!PURCHASES_AVAILABLE) return { status: "unavailable", message: PURCHASES_UNAVAILABLE_MESSAGE };
  return { status: "ok", plan: await api<PlanInfo>("/plan/verify", { method: "POST" }) };
}
