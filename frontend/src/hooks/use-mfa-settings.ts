"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { mfaApi, type MfaStatus } from "@/lib/mfa-api";
import { qk } from "@/lib/query-keys";
import { useAuthStore } from "@/stores";

export function useMfaSettings(userId: string, available: boolean) {
  const queryClient = useQueryClient();
  const key = qk.mfa(userId);
  const status = useQuery({ queryKey: key, queryFn: mfaApi.status, enabled: available });

  function updateSession(accessToken: string, enabled: boolean) {
    useAuthStore.getState().setAccessToken(accessToken);
    queryClient.setQueryData(key, { available: true, enabled, legacy_recovery_codes: false });
    void queryClient.invalidateQueries({ queryKey: qk.sessions.all() });
  }

  async function confirm(enrollment: string, code: string, lockWaitDeadline?: AbortSignal) {
    const result = await mfaApi.confirm(enrollment, code, lockWaitDeadline);
    updateSession(result.access_token, true);
    return result.recovery_codes;
  }

  async function disable(password: string, code: string, lockWaitDeadline?: AbortSignal) {
    const result = await mfaApi.disable(password, code, lockWaitDeadline);
    updateSession(result.access_token, false);
    const { user, setUser } = useAuthStore.getState();
    if (user?.id === userId) setUser({ ...user, mfa_verified: false });
  }

  async function rotateRecoveryCodes(
    password: string,
    code: string,
    lockWaitDeadline?: AbortSignal,
  ) {
    const result = await mfaApi.rotateRecoveryCodes(password, code, lockWaitDeadline);
    queryClient.setQueryData<MfaStatus>(key, (current) =>
      current ? { ...current, legacy_recovery_codes: false } : current,
    );
    return result.recovery_codes;
  }

  return { status, enroll: mfaApi.enroll, confirm, disable, rotateRecoveryCodes };
}
