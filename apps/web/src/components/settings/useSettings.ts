import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SettingsPatch } from "@zeta/shared";
import { api, invalidateDiscover, keys, read, settingsQuery, writeAnswer } from "../../lib/api.ts";
import { useLateError } from "../../lib/useLateError.ts";

/** Saved settings, plus a save that updates them everywhere (theme applies at once). */
export function useSettings() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQuery());
  const onError = useLateError("Couldn't save");
  const save = useMutation({
    // One at a time: the answer to an earlier save can't undo a later one.
    scope: { id: "settings" },
    mutationFn: (patch: SettingsPatch) => read(api.settings.$patch({ json: patch })),
    onSuccess: async (s, patch) => {
      await writeAnswer(qc, settingsQuery(), s);
      // Here, not in mutate()'s onSuccess: that is skipped once I've left the page.
      if (patch.discoverUnreleased !== undefined || patch.hideVersions !== undefined) void invalidateDiscover(qc);
      if (patch.hideVersions !== undefined) void qc.invalidateQueries({ queryKey: keys.relatedAll });
    },
    onError,
  });
  return { settings, save };
}
