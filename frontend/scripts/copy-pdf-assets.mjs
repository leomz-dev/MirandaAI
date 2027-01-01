// Lo que el lector de PDF pide aparte: su proceso en segundo plano, las tipografías y los lectores de planos escaneados.
// Se copia del paquete instalado para que siempre sea de la misma versión. No va en Git.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));
const to = fileURLToPath(new URL('../public/pdfjs/', import.meta.url));
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
cpSync(from + 'legacy/build/pdf.worker.min.mjs', to + 'pdf.worker.min.mjs');
for (const folder of ['wasm', 'standard_fonts', 'cmaps', 'iccs']) cpSync(from + folder, to + folder, { recursive: true });
