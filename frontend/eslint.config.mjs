import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Reglas de preparación para React Compiler (eslint-plugin-react-hooks v7).
      // Endurecerlas requiere migrar los hooks de autoguardado; por ahora quedan
      // como avisos para no romper el guardado existente.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
    },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  globalIgnores([".next/**", ".next-e2e/**", "out/**", "build/**", "public/pdfjs/**", "next-env.d.ts"]),
]);
