import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@core': resolve(import.meta.dirname, 'src/core') }

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: {
    resolve: { alias: { ...alias, '@renderer': resolve(import.meta.dirname, 'src/renderer/src') } },
    plugins: [react()],
    // Minify the renderer: about half the JS on disk (launch set 1.9 MB -> 0.44 MB; measured launch time unchanged).
    // Main/preload stay unminified so their stack traces remain readable.
    build: { minify: true }
  }
})
