import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Regenera las imágenes de la Guía de uso: `npm run guide:images`.
export default defineConfig({ ...base, testDir: './tests/guide-images', expect: { timeout: 20_000 }, use: { ...base.use, deviceScaleFactor: 2 } });
