import { create } from "zustand";

/** Destinations the page on screen adds to quick search while it is mounted. */
export interface CommandPalettePageGroup {
  heading: string;
  items: { label: string; href: string }[];
}

interface CommandPaletteState {
  pageGroup: CommandPalettePageGroup | null;
  setPageGroup: (group: CommandPalettePageGroup | null) => void;
}

export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  pageGroup: null,
  setPageGroup: (pageGroup) => set({ pageGroup }),
}));
