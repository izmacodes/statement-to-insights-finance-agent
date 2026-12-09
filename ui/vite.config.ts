import { defineConfig } from "vite";

const backendProxy = {
  "/api": {
    target: "http://127.0.0.1:8000",
    changeOrigin: true,
  },
  "/scenarios": {
    target: "http://127.0.0.1:8000",
    changeOrigin: true,
  },
  "/journey": {
    target: "http://127.0.0.1:8000",
    changeOrigin: true,
  },
  "/stream": {
    target: "http://127.0.0.1:8000",
    changeOrigin: true,
  },
};

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: backendProxy,
  },
  preview: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: backendProxy,
  },
  test: {
    exclude: ["node_modules/**", "dist/**", "e2e/**"],
  },
});
