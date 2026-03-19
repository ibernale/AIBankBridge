import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: parseInt(process.env.PORT || '5180'),
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
      '/mcp': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
})
