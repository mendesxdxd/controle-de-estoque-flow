import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// O `@/` vem do tsconfig, que o vitest nao le sozinho: sem este alias os testes
// quebram ao importar qualquer coisa do projeto.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
