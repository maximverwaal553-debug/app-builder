import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";

import { useToast } from "@/src/components/toast";
import { purchaseProduct, PURCHASES_AVAILABLE, PurchaseResult, restorePurchases } from "@/src/purchases";
import { planLine, usePlan } from "@/src/components/limit-sheet";
import { Button, Icon, T } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

export function PlanCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const toast = useToast();
  const q = usePlan();
  const p = q.data;
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  // Purchases are not connected yet: this shows an honest message, never a fake success.
  const run = async (key: string, fn: () => Promise<PurchaseResult>) => {
    setBusy(key);
    try {
      const r = await fn();
      if (r.status === "unavailable") toast(r.message);
      else {
        qc.setQueryData(["plan"], r.plan);
        toast(`Je hebt nu ${r.plan.label}`);
      }
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.card} testID="plan-card">
      <T variant="label" style={styles.cardTitle}>
        Plan
      </T>
      <T testID="plan-line">{p ? planLine(p) : "…"}</T>
      {p && PURCHASES_AVAILABLE && p.products.length ? (
        <View style={{ gap: space.sm }}>
          {p.products.map((pr) => (
            <View key={pr.id} style={styles.product} testID={`plan-product-${pr.id}`}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T variant="bodyStrong">{pr.title}</T>
                <T variant="caption">{pr.description}</T>
              </View>
              <T variant="bodyStrong" style={{ color: colors.brandPrimary }} testID={`plan-price-${pr.id}`}>
                {pr.price}
              </T>
              {p.can_purchase ? (
                <Button
                  title="Kopen"
                  variant="secondary"
                  style={styles.buyBtn}
                  loading={busy === pr.id}
                  onPress={() => run(pr.id, () => purchaseProduct(pr.id))}
                  testID={`plan-buy-${pr.id}`}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {p && PURCHASES_AVAILABLE && !p.products.length ? (
        <T variant="caption" testID="plan-max">
          Je hebt het hoogste plan. Bedankt!
        </T>
      ) : null}
      {p?.can_purchase && !PURCHASES_AVAILABLE && p.products.length ? (
        <T variant="caption" testID="plan-unavailable-note">
          Meer medewerkers toevoegen komt binnenkort beschikbaar.
        </T>
      ) : null}
      {p?.can_purchase && PURCHASES_AVAILABLE ? (
        <Button
          title="Aankopen herstellen"
          icon="rotate-ccw"
          variant="ghost"
          loading={busy === "restore"}
          onPress={() => run("restore", restorePurchases)}
          testID="plan-restore-purchases-button"
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  product: { flexDirection: "row", alignItems: "center", gap: space.md, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: c.divider },
  buyBtn: { minHeight: 44, paddingHorizontal: space.md, paddingVertical: space.xs },
  note: { flexDirection: "row", alignItems: "center", gap: space.sm },
}));
