import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

function forceTitlePlugin() {
  return {
    name: 'force-title-plugin',
    transformIndexHtml(html: string) {
      const TARGET_TITLE = '게임 개발 기획 노트';
      let result = html.includes('<title>')
        ? html.replace(/<title>.*?<\/title>/gi, `<title>${TARGET_TITLE}</title>`)
        : html.replace('</head>', `  <title>${TARGET_TITLE}</title>\n</head>`);

      const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
      if (appUrl) {
        result = result
          .replace('<link rel="canonical" href="/" />', `<link rel="canonical" href="${appUrl}/" />`)
          .replace('<meta property="og:url" content="/" />', `<meta property="og:url" content="${appUrl}/" />`)
          .replace('<meta property="og:image" content="/og-image.jpg" />', `<meta property="og:image" content="${appUrl}/og-image.jpg" />`)
          .replace('<meta name="twitter:image" content="/og-image.jpg" />', `<meta name="twitter:image" content="${appUrl}/og-image.jpg" />`)
          .replace('"image": "/og-image.jpg"', `"image": "${appUrl}/og-image.jpg"`);
      }

      return result;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), forceTitlePlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
