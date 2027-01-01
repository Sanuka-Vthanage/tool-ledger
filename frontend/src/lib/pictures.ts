const MAX_SIDE = 600;
/** In characters. The server has the same limit. */
const MAX_LENGTH = 400_000;

const readAs = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });

/** A picture from a file as a small data: address. It is drawn again, so nothing but the picture itself is kept. Null when it is not a picture. */
export async function shrinkPicture(file: File): Promise<string | null> {
  const picture = new Image();
  // Not a blob: address, which the app's security rules do not allow.
  picture.src = await readAs(file);
  try {
    await picture.decode();
  } catch {
    return null;
  }
  const { naturalWidth, naturalHeight } = picture;
  if (!naturalWidth || !naturalHeight) return null;
  const draw = (side: number, type: "image/png" | "image/jpeg") => {
    const fit = side / Math.max(naturalWidth, naturalHeight);
    // An SVG can be drawn larger without getting blurred.
    const scale = file.type === "image/svg+xml" ? fit : Math.min(1, fit);
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(naturalWidth * scale)), height: Math.max(1, Math.round(naturalHeight * scale)) });
    const context = canvas.getContext("2d");
    if (!context) return null;
    if (type === "image/jpeg") {
      // JPEG has no transparency, and invoices are white.
      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(type, 0.9);
  };
  // A photo is too large as a PNG.
  for (const made of [draw(MAX_SIDE, "image/png"), draw(MAX_SIDE, "image/jpeg")]) if (made && made.length <= MAX_LENGTH) return made;
  return null;
}
