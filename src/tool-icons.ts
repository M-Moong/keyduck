/** Right click menu item icons: one 24 box, one 1.8 round line in currentColor, so they follow the theme and hover. */
const P = {
  hand: `<path d="M7.5 13V8.2a1.5 1.5 0 0 1 3 0V5.5a1.5 1.5 0 0 1 3 0v2.7a1.5 1.5 0 0 1 3 0v5.8c0 3.8-2 6.5-5 6.5-2.4 0-3.6-1.4-5-3.8l-1.6-2.7a1.4 1.4 0 0 1 2.4-1.4z"/><path d="M10.5 9v3M13.5 8.2V12"/>`,
  hammer: `<rect x="4" y="3.5" width="16" height="7.5" rx="3.5"/><rect x="10.2" y="11" width="3.6" height="9.5" rx="1.8"/>`,
  cap: `<rect x="3.5" y="4.5" width="17" height="15" rx="4.5"/><rect x="7.5" y="8" width="9" height="6.5" rx="2.5"/>`,
  rubber: `<path d="M3 8.5l3-.9M9 4.2a3.6 3.6 0 0 1 3.6 3.6c0 1.2-.4 2-1.1 2.8 1 .4 1.9.2 3 .2 3 0 5.5 1.6 5.5 4.2 0 3.2-3.4 5.5-8 5.5s-8-2-8-5c0-2 1.2-3.4 3-4.1A3.6 3.6 0 0 1 9 4.2z"/><circle cx="9.5" cy="7.2" r=".6" fill="currentColor"/>`,
  plunger: `<path d="M12 3v9"/><path d="M5 20.5c0-5.2 3-8.5 7-8.5s7 3.3 7 8.500z"/><path d="M7.7 16.500h8.6"/>`,
  pet: `<path d="M12 20.500S4.5 16 4.5 10.200A4.2 4.2 0 0 1 12 7.700a4.2 4.2 0 0 1 7.5 2.500C19.5 16 12 20.5 12 20.500z"/>`,
};
export const TOOL_ICON = Object.fromEntries(
  Object.entries(P).map(([k, v]) => [
    k,
    `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${v}</svg>`,
  ]),
) as Record<keyof typeof P, string>;
