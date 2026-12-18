import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { createContext, useCallback, useContext, useState } from "react";
import { View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { PURCHASES_AVAILABLE } from "@/src/purchases";
import { Sheet } from "@/src/components/sheet";
import { Button, Icon, T } from "@/src/components/ui";
import { makeStyles, radius, space, useTheme } from "@/src/theme";

export type PlanId = "free" | "plan75" | "unlimited";
export type Product = { id: string; title: string; price: string; description: string };
export type PlanInfo = { plan: PlanId; label: string; limit: number | null; active_staff: number; can_purchase: boolean; products: Product[] };

export function usePlan() {
  const { user } = useAuth();
  return useQuery({ queryKey: ["plan"], queryFn: () => api<PlanInfo>("/plan"), enabled: !!user });
}

export function planLine(p: PlanInfo) {
  return p.limit === null ? `${p.label} · ${p.active_staff} medewerkers` : `${p.label} · ${p.active_staff} van ${p.limit} medewerkers`;
}

const LimitContext = createContext<() => void>(() => {});
/** Shows the friendly "limit reached" sheet (used when the backend answers 402). */
export const useShowLimitSheet = () => useContext(LimitContext);

export function LimitSheetProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const show = useCallback(() => setVisible(true), []);
  return (
    <LimitContext.Provider value={show}>
      {children}
      <LimitSheet visible={visible} onClose={() => setVisible(false)} />
    </LimitContext.Provider>
  );
}

function LimitSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const plan = usePlan();
  const p = plan.data;
  return (
    <Sheet visible={visible} onClose={onClose} title="Je plan zit vol" testID="limit-sheet">
      <View style={{ gap: space.lg }}>
        <View style={styles.info}>
          <Icon name="users" size={24} color={colors.brandPrimary} />
          <T style={{ flex: 1 }} testID="limit-sheet-message">
            {p ? `${planLine(p)}. ` : ""}{PURCHASES_AVAILABLE ? "Upgrade je plan of verwijder" : "Verwijder"} medewerkers die niet meer bij je werken. Al het andere blijft gewoon
            werken.
          </T>
        </View>
        {PURCHASES_AVAILABLE ? (
          <Button
            title="Plan upgraden"
            icon="sparkles"
            onPress={() => {
              onClose();
              router.push({ pathname: "/(tabs)/instellingen", params: { plan: "1" } });
            }}
            testID="limit-sheet-upgrade-button"
          />
        ) : (
          <T variant="caption" style={{ textAlign: "center" }} testID="limit-sheet-coming-soon">
            Meer medewerkers toevoegen komt binnenkort beschikbaar.
          </T>
        )}
        <Button
          title="Medewerkers opschonen"
          icon="user-minus"
          variant="secondary"
          onPress={() => {
            onClose();
            router.push("/(tabs)/personeel");
          }}
          testID="limit-sheet-cleanup-button"
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  info: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: c.brandTertiary },
}));
