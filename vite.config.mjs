import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default {
  root: __dirname,
  publicDir: false,
  appType: 'custom',
  server: {
    middlewareMode: true,
    hmr: {
      port: 24678,
    },
  },
  optimizeDeps: {
    entries: ['public/dev-entry.js'],
  },
};
