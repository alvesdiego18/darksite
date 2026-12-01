// First file of the "frames" content-script registrations (see background.js computeMatches).
// Those registrations cover domains excluded from the theme, only so that a frame of such a
// domain embedded in an active site follows the top-level site. In a top-level page the next
// script reads this flag and stops at once.
globalThis.__sdmFramesOnly = true;
