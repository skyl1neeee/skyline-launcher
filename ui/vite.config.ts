import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: "0.0.0.0",
    port: Number(process.env.PORT) || 1420,
    strictPort: true,
    allowedHosts: true,
  },
});
