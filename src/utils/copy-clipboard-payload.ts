const SVG_MIME_TYPE = "image/svg+xml";
const BASE64_CHUNK_SIZE = 0x8000;

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + BASE64_CHUNK_SIZE),
    );
  }
  return btoa(binary);
}

/** Encodes an SVG document as a self-contained image data URI. */
export function svgDataUri(svg: string): string {
  return `data:${SVG_MIME_TYPE};base64,${encodeBase64Utf8(svg)}`;
}

/** Rich-text clipboard payload: an embedded SVG image, never raw markup. */
export function buildSvgClipboardHtml(svg: string): string {
  return `<img src="${svgDataUri(svg)}" alt="Mermaid diagram">`;
}
