import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync, existsSync } from 'fs'
import { resolve } from 'path'

// https://vitejs.dev/config/
const setting = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set. Start the dev server with tools/compose.ps1, or set it from docker/secrets/endpoints.env.`)
  return value
}

export default defineConfig(({ command }) => ({
  plugins: [tailwindcss(), react()],
  // Only the dev server needs these; a build reads no host or port.
  server: command !== 'serve' || process.env.VITEST ? undefined : {
    port: Number(setting('FRONTEND_DEV_PORT')),
    host: true,
    https: process.env.HTTPS_ENABLED === 'true' ? (() => {
      const keyPath = resolve(import.meta.dirname, 'certs/frontend-key.pem')
      const certPath = resolve(import.meta.dirname, 'certs/frontend-cert.pem')
      
      if (existsSync(keyPath) && existsSync(certPath)) {
        return {
          key: readFileSync(keyPath),
          cert: readFileSync(certPath),
        }
      } else {
        console.warn('⚠️  HTTPS certificates not found. Run: npm run generate-certs')
        console.warn('   Falling back to HTTP mode')
        return false
      }
    })() : false,
    proxy: {
      // Paper portfolios have their own service (nginx routes it the same way in the container).
      '/api/portfolio': {
        target: setting('PORTFOLIO_URL'),
        changeOrigin: true,
      },
      '/api': {
        target: setting('WEB_API_URL'),
        changeOrigin: true,
        secure: false, // Allow self-signed certificates in development
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
}))
