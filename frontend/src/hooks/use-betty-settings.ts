"use client";

import { useQuery } from "@tanstack/react-query";

import { fetchBettySettingsDataSources } from "@/lib/betty/settings";
import { qk } from "@/lib/query-keys";

/** The imported source_files catalogue behind the Settings data-sources tab. */
export function useBettySettingsDataSources() {
  return useQuery({
    queryKey: qk.betty.settingsDataSources(),
    queryFn: fetchBettySettingsDataSources,
    staleTime: 60_000,
  });
}
