import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AppSettings, SettingsPatch } from "@zeta/shared";
import { api, keys, read, settingsQuery } from "../../lib/api.ts";

/** Saved settings, plus a save that updates them everywhere (theme applies at once). */
export function useSettings() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQuery());
  const save = useMutation({
    mutationFn: (patch: SettingsPatch) => read<AppSettings>(api.settings.$patch({ json: patch })),
    onSuccess: (s) => qc.setQueryData(keys.settings, s),
  });
  return { settings, save };
}
