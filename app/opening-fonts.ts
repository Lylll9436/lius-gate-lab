/*
 * The fonts of the opening view, ready before its text is first laid out (pages-entry). Laying it out
 * would otherwise wait for one of them and be done over for the rest.
 */

/**
 * The site's own faces: one only starts to load once some text has been laid out without it, and all of
 * that text is then laid out again. Their files are on the way with the page (vite.pages.config's
 * preloads), so asked for as the script starts they are mostly there in time; nothing waits for them
 * where they are not.
 */
export function askForFaces() {
  for (const face of ['1em "Fraunces Variable"', '1em "Inter Variable"', '400 1em "IBM Plex Mono"', '500 1em "IBM Plex Mono"'])
    void document.fonts?.load(face).catch(() => {});
}
/**
 * The system's: the first of them asked for has the browser open the machine's fonts, and the first
 * character that none of its text's own faces has sends it through every one of them, each for as long
 * as the rest of the first layout takes. In English that is the language switch's 中文, so a switch of
 * the same look is laid out first with `text`, in `family` or its own (unseen, alone on the page, and
 * gone again), and the browser remembers what it found.
 */
export function findSystemFonts(text: string, family = '') {
  const probe = document.createElement('button');
  probe.className = 'lang-switch';
  probe.textContent = text;
  probe.style.cssText = 'position:absolute;visibility:hidden';
  if (family) probe.style.fontFamily = family;
  document.body.appendChild(probe);
  probe.getBoundingClientRect();
  probe.remove();
}
