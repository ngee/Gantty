// Export the board (an SVG) as PNG or a one-page PDF. Everything happens locally.
export function buildPdf(jpeg: Uint8Array, imgW: number, imgH: number): Uint8Array {
  const pageW = 842; // A4 landscape width in points; the height follows the board's shape
  const pageH = Math.max(100, Math.round((pageW * imgH) / imgW));
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); len += u.length; };
  const obj = (n: number, body: () => void) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push("\nendobj\n"); };
  push("%PDF-1.4\n");
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"));
  obj(3, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
  obj(4, () => {
    push(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    push(jpeg); push("\nendstream");
  });
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
  obj(5, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  const xref = len;
  push("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function toCanvas(svg: SVGSVGElement, scale: number): Promise<HTMLCanvasElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.querySelectorAll("[data-anim]").forEach((n) => { // animated positions become plain transform attributes
    const el = n as SVGElement, m = /translateY\((-?[\d.]+)px\)/.exec(el.getAttribute("style") ?? "");
    if (m) el.setAttribute("transform", `translate(0 ${m[1]})`);
    el.removeAttribute("style");
  });
  clone.querySelectorAll("[data-noexport]").forEach((n) => n.remove()); // interface buttons are not part of the picture
  const w = svg.width.baseVal.value, h = svg.height.baseVal.value;
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("Could not draw the board.")); img.src = url; });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function rasterise(svg: SVGSVGElement, scale: number, mime: "image/png" | "image/jpeg") {
  const canvas = await toCanvas(svg, scale);
  const b64 = canvas.toDataURL(mime, 0.92).split(",")[1];
  return { b64, width: canvas.width, height: canvas.height };
}

// ---------- pictures for PowerPoint ----------
const CRC_TABLE = (() => { const t: number[] = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t.push(c >>> 0); } return t; })();
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes the resolution into a PNG (a pHYs chunk after the header), so that PowerPoint pastes it at its real size. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((v, i) => png[i] !== v)) return png;
  const ppm = Math.round(dpi / 0.0254);                         // pixels per metre
  const chunk = new Uint8Array(21);                              // length(4) + "pHYs"(4) + data(9) + crc(4)
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;    // unit: metre
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, 33), 0); out.set(chunk, 33); out.set(png.subarray(33), 33 + chunk.length);   // IHDR ends at byte 33
  return out;
}

/** The board as PNG bytes, `width` pixels wide. */
export async function renderPng(svg: SVGSVGElement, width: number): Promise<Uint8Array> {
  const canvas = await toCanvas(svg, width / svg.width.baseVal.value);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) throw new Error("Could not create the picture.");
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportPng(svg: SVGSVGElement): Promise<string> {
  return (await rasterise(svg, 2, "image/png")).b64;
}

export async function exportPdf(svg: SVGSVGElement): Promise<string> {
  const { b64, width, height } = await rasterise(svg, 2, "image/jpeg");
  const bin = atob(b64);
  const jpeg = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return toBase64(buildPdf(jpeg, width, height));
}
