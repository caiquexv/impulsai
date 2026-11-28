import QRCode from "qrcode";

export type QrMatrix = { size: number; path: string };

/** Gera a matriz do QR localmente (sem serviço externo) como um path SVG de módulos 1×1. */
export function buildQrMatrix(text: string): QrMatrix {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const { size } = modules;
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (modules.get(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return { size, path };
}

export const QR_QUIET_ZONE = 4;

/** SVG autônomo para download, com zona de silêncio e fundo branco. */
export function qrSvgMarkup({ size, path }: QrMatrix): string {
  const total = size + QR_QUIET_ZONE * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">`
    + `<rect width="${total}" height="${total}" fill="#ffffff"/>`
    + `<path transform="translate(${QR_QUIET_ZONE} ${QR_QUIET_ZONE})" fill="#160f12" d="${path}"/></svg>`;
}
