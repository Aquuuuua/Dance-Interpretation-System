import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'
import { refineBvhPlugin } from './backend/refineBvh.mjs'
import { motionGenerationPlugin } from './backend/motionGeneration.mjs'

// Keep BVH and interpolation requests on the page's origin, including LAN access.
const motionTarget = 'http://localhost:' + (process.env.MOTION_BACKEND_PORT || '8010')
const motionProxy = {
  '/bvh': { target: motionTarget, changeOrigin: true },
  '/api/blend': { target: motionTarget, changeOrigin: true },
}

// https://vite.dev/config/
const projectDirectory = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig(({ mode }) => ({
  plugins: [vue(), refineBvhPlugin(projectDirectory), motionGenerationPlugin(projectDirectory, {
    ...loadEnv(mode, projectDirectory, ''), ...process.env,
  })],
  server: { proxy: motionProxy },
  preview: { proxy: motionProxy },
}))
