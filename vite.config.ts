import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The core's HTTP API sends no CORS headers, so a browser app cannot call it cross-origin.
// In development the dev server forwards /core/* to the core (same origin for the browser). The core stays untouched.
// Port 5174 so it can run beside finance-ui (5173). Separate origins also mean separate login sessions.
const target = process.env.CORE_PROXY_TARGET ?? "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: { "/core": { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/core/, "") } },
  },
  test: { include: ["tests/**/*.test.ts"] },
} as never);
