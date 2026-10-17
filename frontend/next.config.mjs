import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** @type {import('next').NextConfig} */
export default { distDir: process.env.MIRANDA_E2E === '1' ? '.next-e2e' : '.next', turbopack: { root }, outputFileTracingRoot: root };
