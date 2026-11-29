import type { DndFieldBox } from "@/lib/dnd/layout";

/**
 * Fixed positions (react-pdf points from the top-left of an A4 page) of the
 * boxes on the novel's mail-back pages, shared by the renderer
 * (lib/plugins/novel.tsx) and the reader (lib/novel-check.ts). Each sits on
 * a page of its own with nothing of variable length above it, as with the
 * DnD move page (see lib/dnd/layout.ts).
 */
export const APP_URL = "https://my.dailyscribe.ca";

/** "Done, send me the next reading" on the repeat-mode page. */
export const NOVEL_DONE_BOX: DndFieldBox = { id: "done", label: "Done", kind: "checkbox", top: 175, left: 72, width: 22, height: 22 };

/** One box per suggestion on the "What's next" page, in nextChoices order. */
export const NOVEL_NEXT_SLOTS: DndFieldBox[] = Array.from({ length: 6 }, (_, i) => ({
  id: `next_${i}`,
  label: `Book ${i + 1}`,
  kind: "checkbox" as const,
  top: 175 + i * 40,
  left: 72,
  width: 16,
  height: 16,
}));
