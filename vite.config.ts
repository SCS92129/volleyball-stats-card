import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// base 用相對路徑，GitHub Pages 子目錄與 Vercel 根目錄都能直接使用
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})
