export function setDecoder(
  loader: () => Promise<{
    readCameraFrame(canvas: HTMLCanvasElement): Promise<string | null>;
  }>,
): void;
