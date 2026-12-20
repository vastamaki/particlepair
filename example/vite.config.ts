import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const captures = (): Plugin => ({
  name: "captures",
  configureServer(server) {
    server.middlewares.use("/__capture", (request, response) => {
      const [take, file] = (request.url ?? "").split("?")[0]!.split("/").filter(Boolean);
      if (request.method !== "POST" || !take || !file || !/^[\w.-]+$/.test(take) || !/^[\w.-]+$/.test(file)) {
        response.statusCode = 400;
        response.end();
        return;
      }
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const folder = path.resolve(import.meta.dirname, "captures", take);
        mkdirSync(folder, { recursive: true });
        writeFileSync(path.join(folder, file), Buffer.concat(chunks));
        response.end("ok");
      });
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), ...(process.env.PARTICLEPAIR_PLAIN ? [] : [basicSsl()]), captures()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: { host: !process.env.PARTICLEPAIR_PLAIN, port: Number(process.env.PORT) || 5273, strictPort: true },
});
