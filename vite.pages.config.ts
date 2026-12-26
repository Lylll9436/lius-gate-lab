import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
if (basePath && !/^\/[a-zA-Z0-9._-]+$/.test(basePath))
  throw new Error('NEXT_PUBLIC_BASE_PATH must be empty or a repository path.');

/**
 * What the opening asks for as soon as the page's first lines are read, not once its script has run:
 * - the opening view's fonts, so that its text is laid out once, in them, not first in a fallback and
 *   again as they come (pages-entry has them ready before it);
 * - the town's code, after everything the page itself needs (they are asked for in this order): it is
 *   wanted as soon as the page is up, and on a slow line it was only asked for then. (Not marked `low`:
 *   it would wait as well for what the page finds to load later, such as the news photos.)
 */
const openingFonts = /(?:fraunces-latin-opsz|inter-latin-wght|ibm-plex-mono-latin-[45]00)-normal-[\w-]+\.woff2$/;
const preloadOpening: Plugin = {
  name: 'preload-opening',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, { bundle }) => {
      const link = (attrs: Record<string, string>) => ({ tag: 'link', attrs: { ...attrs, crossorigin: '' }, injectTo: 'head' as const }),
        files = Object.values(bundle ?? {});
      return [
        ...files.filter(({ fileName }) => openingFonts.test(fileName)).map(({ fileName }) => link({ rel: 'preload', as: 'font', type: 'font/woff2', href: `${basePath}/${fileName}` })),
        ...files
          .filter((file) => file.type === 'chunk' && file.isDynamicEntry && ['town-plan', 'city-scene'].includes(file.name))
          .map(({ fileName }) => link({ rel: 'modulepreload', href: `${basePath}/${fileName}` })),
      ];
    },
  },
};

// GitHub Pages serves static files. Reuse the exact same application and scene.
export default defineConfig({
  base: `${basePath}/`,
  plugins: [react(), preloadOpening],
  css: { postcss: { plugins: [tailwindcss()] } },
  define: { 'process.env.NEXT_PUBLIC_BASE_PATH': JSON.stringify(basePath) },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
      'next/image': fileURLToPath(
        new URL('./app/static-image.tsx', import.meta.url),
      ),
    },
  },
  build: { outDir: 'dist/pages', manifest: true },
});
