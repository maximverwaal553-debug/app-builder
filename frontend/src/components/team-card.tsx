import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Pressable, Share, View } from "react-native";

import { api, Member, Team } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ConfirmSheet } from "@/src/components/sheet";
import { useToast } from "@/src/components/toast";
import { Button, Icon, T } from "@/src/components/ui";
import { fonts, makeStyles, radius, space, useTheme } from "@/src/theme";

export function useTeam() {
  return useQuery({ queryKey: ["team"], queryFn: () => api<Team>("/team") });
}

/** The company invite code with copy + share buttons (shown to every leidinggevende). */
export function InviteCode() {
  const styles = useStyles();
  const { user } = useAuth();
  const toast = useToast();
  const q = useTeam();
  const code = q.data?.invite_code ?? "";
  const shareText = `Je bent uitgenodigd als leidinggevende bij ${user?.company_name ?? "onze zaak"} in Horeca Checklijst. Kies bij registreren "Ik heb een code" en vul deze code in: ${code}`;
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.codeBox}>
        <T style={styles.code} testID="team-invite-code" selectable>
          {q.isLoading ? "…" : code}
        </T>
      </View>
      <View style={styles.row}>
        <Button
          title="Kopiëren"
          icon="copy"
          variant="secondary"
          style={{ flex: 1 }}
          disabled={!code}
          onPress={async () => {
            await Clipboard.setStringAsync(code);
            toast("Code gekopieerd");
          }}
          testID="team-copy-code-button"
        />
        <Button
          title="Delen"
          icon="share-2"
          variant="secondary"
          style={{ flex: 1 }}
          disabled={!code}
          onPress={() => Share.share({ message: shareText }).catch(() => {})}
          testID="team-share-code-button"
        />
      </View>
    </View>
  );
}

// Invite code + list of leidinggevenden. Only the owner can renew the code or remove people.
export function TeamCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmNew, setConfirmNew] = useState(false);
  const [toRemove, setToRemove] = useState<Member | null>(null);
  const q = useTeam();
  const isOwner = user?.role === "owner";

  const regenerate = useMutation({
    mutationFn: () => api<Team>("/team/code", { method: "POST" }),
    onSuccess: (t) => {
      qc.setQueryData(["team"], t);
      setConfirmNew(false);
      toast("Nieuwe code gemaakt. De oude code werkt niet meer.");
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  const remove = useMutation({
    mutationFn: (m: Member) => api<Team>(`/team/${m.id}`, { method: "DELETE" }),
    onSuccess: (t, m) => {
      qc.setQueryData(["team"], t);
      setToRemove(null);
      qc.invalidateQueries({ queryKey: ["trash"] });
      toast(`${m.name || m.email} is verwijderd`, "success", {
        label: "Ongedaan maken",
        onPress: async () => {
          try {
            qc.setQueryData(["team"], await api<Team>(`/team/${m.id}/restore`, { method: "POST" }));
            qc.invalidateQueries({ queryKey: ["trash"] });
            toast(`${m.name || m.email} is teruggezet`);
          } catch (e: any) {
            toast(e.message, "error");
          }
        },
      });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });

  return (
    <View style={styles.card} testID="team-card">
      <T variant="label" style={styles.cardTitle}>
        Leidinggevenden
      </T>
      <T style={{ color: colors.muted }}>
        Geef deze code aan collega-leidinggevenden. Met de code maken ze een eigen login voor deze zaak.
      </T>
      <InviteCode />
      {isOwner ? (
        <Button title="Nieuwe code maken" icon="refresh-cw" variant="ghost" onPress={() => setConfirmNew(true)} testID="team-new-code-button" />
      ) : null}

      <View style={styles.list} testID="team-members-list">
        {(q.data?.members ?? []).map((m) => (
          <View key={m.id} style={styles.member} testID={`team-member-${m.id}`}>
            <View style={styles.avatar}>
              <Icon name={m.role === "owner" ? "crown" : "user"} size={18} color={colors.brandPrimary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.nameRow}>
              <T variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                {m.name || m.email.split("@")[0]}
                {m.id === user?.id ? " (jij)" : ""}
              </T>
              {m.role === "owner" ? (
                <T variant="caption" style={styles.ownerBadge} testID={`team-owner-badge-${m.id}`}>
                  Eigenaar
                </T>
              ) : null}
              </View>
              <T variant="caption" numberOfLines={1} ellipsizeMode="middle">
                {m.email}
              </T>
            </View>
            {isOwner && m.role === "manager" ? (
              <Pressable
                testID={`team-remove-${m.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${m.name || m.email} verwijderen`}
                onPress={() => setToRemove(m)}
                style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: colors.surfaceTertiary }]}
              >
                <Icon name="user-minus" size={20} color={colors.error} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {q.data && q.data.members.length === 1 ? (
          <T variant="caption" testID="team-empty">
            Nog geen leidinggevenden aangesloten.
          </T>
        ) : null}
      </View>

      <ConfirmSheet
        visible={confirmNew}
        title="Nieuwe code maken?"
        message="De huidige code werkt direct niet meer. Wie al is aangesloten, houdt gewoon toegang."
        confirmLabel="Nieuwe code maken"
        confirmIcon="refresh-cw"
        loading={regenerate.isPending}
        onClose={() => setConfirmNew(false)}
        onConfirm={() => regenerate.mutate()}
      />
      <ConfirmSheet
        visible={!!toRemove}
        title="Leidinggevende verwijderen?"
        message={`${toRemove?.name || toRemove?.email || ""} wordt direct uitgelogd en kan niet meer inloggen. Je kunt dit 30 dagen terugzetten via Recent verwijderd.`}
        confirmLabel="Verwijderen"
        confirmIcon="user-minus"
        loading={remove.isPending}
        onClose={() => setToRemove(null)}
        onConfirm={() => toRemove && remove.mutate(toRemove)}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surfaceSecondary, borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border },
  cardTitle: { color: c.muted, textTransform: "uppercase", letterSpacing: 0.8 },
  codeBox: { borderRadius: radius.md, backgroundColor: c.brandTertiary, paddingVertical: space.lg, alignItems: "center" },
  code: { fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: 6, color: c.brandPrimary },
  row: { flexDirection: "row", gap: space.sm },
  list: { gap: space.sm, borderTopWidth: 1, borderTopColor: c.divider, paddingTop: space.md },
  member: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 48 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  ownerBadge: { color: c.onBrandTertiary, backgroundColor: c.brandTertiary, borderRadius: radius.pill, paddingHorizontal: space.sm, paddingVertical: 1, overflow: "hidden" },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
}));
