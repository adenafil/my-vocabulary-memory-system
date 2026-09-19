function padded(value: number): string {
  return value.toString().padStart(2, "0");
}

export function captureObjectKeys(captureId: string, date = new Date()): { display: string; thumbnail: string } {
  const prefix = `captures/${date.getUTCFullYear()}/${padded(date.getUTCMonth() + 1)}/${captureId}`;
  return {
    display: `${prefix}/display.webp`,
    thumbnail: `${prefix}/thumbnail.webp`,
  };
}
