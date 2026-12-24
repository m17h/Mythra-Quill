/** Dialogs of the References tab and table formulas (rendered by ./index.tsx). */
export type ReferenceDialogState =
  | { type: 'citation'; /** Edit the citation at the selection instead of inserting one. */ edit?: boolean }
  | { type: 'source'; /** Source to edit; a new one without it. */ tag?: string; /** Cite the new source. */ insert?: boolean }
  | { type: 'manageSources' }
  | { type: 'toc'; /** List to change; insert a new one without it. */ id?: string }
  | { type: 'tableOfFigures'; id?: string }
  | { type: 'index'; id?: string }
  | { type: 'markIndexEntry'; /** Entry field to change. */ pos?: number }
  | { type: 'formula' }
