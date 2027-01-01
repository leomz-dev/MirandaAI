import type { PDFDocumentProxy } from "pdfjs-dist";

// El plano llega en foto, captura o PDF. El servidor solo recibe JPG o PNG: lo demás se convierte aquí, en el navegador.

const MAX_SEND = 12582912, MAX_FILE = 60 * 1024 * 1024;
/** Lado mayor de la imagen. Suficiente para leer las cotas y dentro de lo que admite un teléfono. */
const SIDE = 3000;
export const planTypes = "image/jpeg,image/png,image/webp,application/pdf";

export type PlanSource = {
  pages: number;
  /** La página pedida, contada desde 1, lista para subir. */
  image: (page: number) => Promise<File>;
  close: () => void;
};
/** Aviso escrito para quien sube el plano. */
export class PlanFileError extends Error {}

export const isPdf = (file: { name: string; type: string }) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

async function toFile(canvas: HTMLCanvasElement) {
  const blob = (type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let result = await blob("image/png");
  // Una foto en PNG pesa demasiado; un dibujo, no.
  if (!result || result.size > MAX_SEND) result = await blob("image/jpeg", 0.92);
  canvas.width = canvas.height = 0;
  if (!result || result.size > MAX_SEND) throw new PlanFileError("No se pudo preparar el plano. Prueba con una captura de pantalla.");
  return new File([result], result.type === "image/png" ? "plano.png" : "plano.jpg", { type: result.type });
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new PlanFileError("Este navegador no pudo preparar el plano. Prueba en otro equipo.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

async function openImage(file: File): Promise<PlanSource> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new PlanFileError("No se pudo abrir esa imagen. Usa JPG, PNG o PDF.");
  });
  const { width, height } = bitmap;
  if (["image/jpeg", "image/png"].includes(file.type) && file.size <= MAX_SEND && width * height <= 40_000_000) {
    bitmap.close();
    return { pages: 1, image: async () => file, close: () => {} };
  }
  return { pages: 1, close: () => bitmap.close(), image: async () => {
    const scale = Math.min(1, SIDE / Math.max(width, height));
    const { canvas, context } = canvasOf(width * scale, height * scale);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return toFile(canvas);
  } };
}

async function openPdf(file: File): Promise<PlanSource> {
  // El lector pesa: solo se descarga cuando alguien elige un PDF. La versión para navegadores anteriores cubre más teléfonos.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs").catch(() => {
    throw new PlanFileError("No se pudo cargar el lector de PDF. Revisa la conexión y elige el archivo otra vez.");
  });
  pdfjs.GlobalWorkerOptions.workerSrc = `/pdfjs/pdf.worker.min.mjs?v=${pdfjs.version}`;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: "/pdfjs/wasm/", standardFontDataUrl: "/pdfjs/standard_fonts/", cMapUrl: "/pdfjs/cmaps/", iccUrl: "/pdfjs/iccs/",
  });
  let document: PDFDocumentProxy;
  try {
    document = await task.promise;
  } catch (e) {
    void task.destroy();
    throw new PlanFileError((e as Error)?.name === "PasswordException"
      ? "Ese PDF tiene clave. Guárdalo sin clave o sube una captura del plano."
      : "No se pudo abrir ese PDF. Puede estar dañado: prueba con una captura del plano.");
  }
  return { pages: document.numPages, close: () => void task.destroy(), image: async (number) => {
    try {
      const page = await document.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SIDE / Math.max(size.width, size.height) });
      const { canvas, context } = canvasOf(viewport.width, viewport.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      page.cleanup();
      return await toFile(canvas);
    } catch (e) {
      throw e instanceof PlanFileError ? e : new PlanFileError("No se pudo leer esa página. Prueba con otra o con una captura del plano.");
    }
  } };
}

export async function openPlan(file: File): Promise<PlanSource> {
  if (!file.size) throw new PlanFileError("Ese archivo está vacío. Elige otro.");
  if (file.size > MAX_FILE) throw new PlanFileError("Ese archivo pesa más de 60 MB. Sube solo la página del plano o una captura.");
  return isPdf(file) ? openPdf(file) : openImage(file);
}
