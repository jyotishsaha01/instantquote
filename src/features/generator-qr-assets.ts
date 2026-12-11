import { encode, renderSVG } from "uqr";

const options = { ecc: "M", border: 4, blackColor: "black", whiteColor: "white" } as const;

export function generateQuotationQr(url: string) {
  const { data: matrix, size } = encode(url, options);
  const scale = Math.ceil(1200 / size);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("QR rendering is unavailable.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000000";
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect(x * scale, y * scale, scale, scale);
  }));
  const png = canvas.toDataURL("image/png");
  if (!png.startsWith("data:image/png;base64,")) throw new Error("PNG export is unavailable.");
  const svg = "data:image/svg+xml," + encodeURIComponent(renderSVG(url, options));
  return { png, svg };
}
