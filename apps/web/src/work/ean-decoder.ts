import { eanModuleCandidates } from "@dentax/domain";
import { eanWasmBytes } from "./ean-wasm-bytes";

type DecodeFn = (pointer: number, length: number) => number;

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorInstance {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

type EanDecoder = {
  decodeModules(modules: readonly number[]): string | null;
};

let loading: Promise<EanDecoder> | null = null;

function loadEanDecoder(): Promise<EanDecoder> {
  loading ??= WebAssembly.instantiate(eanWasmBytes).then(({ instance }) => {
    const memory = instance.exports.memory;
    const decode = instance.exports.decode;
    if (
      !(memory instanceof WebAssembly.Memory) ||
      typeof decode !== "function"
    ) {
      throw new Error("The barcode decoder did not load.");
    }
    const decodeFn = decode as DecodeFn;
    return {
      decodeModules(modules: readonly number[]): string | null {
        if (modules.length !== 95) return null;
        const bytes = new Uint8Array(memory.buffer);
        for (let index = 0; index < 95; index += 1) {
          bytes[512 + index] = modules[index] === 1 ? 1 : 0;
        }
        const pointer = decodeFn(512, 95);
        if (pointer === 0) return null;
        const out = new Uint8Array(memory.buffer, pointer, 13);
        let text = "";
        for (const byte of out) {
          if (byte < 48 || byte > 57) return null;
          text += String.fromCharCode(byte);
        }
        return text;
      },
    };
  });
  return loading;
}

function barcodeDetector(): BarcodeDetectorConstructor | null {
  const candidate = (globalThis as { BarcodeDetector?: unknown })
    .BarcodeDetector;
  return typeof candidate === "function"
    ? (candidate as BarcodeDetectorConstructor)
    : null;
}

async function detectNative(canvas: HTMLCanvasElement): Promise<string | null> {
  const Detector = barcodeDetector();
  if (Detector === null) return null;
  try {
    const detector = new Detector({
      formats: [
        "ean_13",
        "ean_8",
        "upc_a",
        "upc_e",
        "code_128",
        "data_matrix",
        "qr_code",
      ],
    });
    const codes = await detector.detect(canvas);
    const raw = codes.find((code) => code.rawValue.trim() !== "");
    return raw === undefined ? null : raw.rawValue.trim();
  } catch {
    return null;
  }
}

function grayRow(image: ImageData, y: number): Uint8Array {
  const row = new Uint8Array(image.width);
  const start = y * image.width * 4;
  for (let x = 0; x < image.width; x += 1) {
    const index = start + x * 4;
    const red = image.data[index] ?? 0;
    const green = image.data[index + 1] ?? 0;
    const blue = image.data[index + 2] ?? 0;
    row[x] = (red * 54 + green * 183 + blue * 19) >> 8;
  }
  return row;
}

/** BarcodeDetector when the browser has it, otherwise the small WASM decoder. */
export async function readCameraFrame(
  canvas: HTMLCanvasElement,
): Promise<string | null> {
  const native = await detectNative(canvas);
  if (native !== null) return native;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null || canvas.width === 0 || canvas.height === 0)
    return null;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const decoder = await loadEanDecoder();
  for (const ratio of [0.5, 0.38, 0.62, 0.3, 0.7]) {
    const y = Math.min(
      image.height - 1,
      Math.max(0, Math.floor(image.height * ratio)),
    );
    for (const modules of eanModuleCandidates(grayRow(image, y))) {
      const digits = decoder.decodeModules(modules);
      if (digits !== null) return digits;
    }
  }
  return null;
}
