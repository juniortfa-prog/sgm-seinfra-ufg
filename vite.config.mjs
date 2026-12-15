import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: ['index.html', 'integracao/index.html', 'operacao/index.html', 'campo/index.html', 'painel/index.html'],
    },
  },
});
