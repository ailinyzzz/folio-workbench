/** Deliberately different SVGs for entry display and filesystem rename.
 * Register stable Folio identifiers instead of host icon aliases. */
export const ENTRY_INFO_ICON='folio-entry-info';
export const REAL_RENAME_ICON='folio-real-rename';
export const FOLIO_ICONS:Record<string,string>={
 [ENTRY_INFO_ICON]:'<g transform="scale(4.1666667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18 7.5 6 13 18M4 14h7M17 5h5M19.5 5v14M17 19h5"/></g>',
 [REAL_RENAME_ICON]:'<g transform="scale(4.1666667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8H4a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h1M14 8h6a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-6M8 4h4M10 4v16M8 20h4"/></g>',
};
