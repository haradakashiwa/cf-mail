import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  build: { outDir: "dist" },
  server: {
    port: 5173,
    // 开发时 API 转发到 wrangler dev
    proxy: {
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
        // Worker 会校验写请求的 Origin，开发代理下改写为 API 自身地址
        configure: (proxy) =>
          proxy.on("proxyReq", (req) => {
            if (req.getHeader("origin") === "http://localhost:5173") req.setHeader("origin", "http://localhost:8787");
          }),
      },
      "/mcp": { target: "http://localhost:8787", changeOrigin: true },
    },
  },
});
