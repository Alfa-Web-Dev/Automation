import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' makes the built files load correctly inside the Android app.
export default defineConfig({
  plugins: [react()],
  base: './',
});
