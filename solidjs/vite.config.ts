import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig({
  plugins: [solid()],
  preview: { allowedHosts: ['offidia-solid.advancequiz.cloud'] },
})
