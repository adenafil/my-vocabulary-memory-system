import type { SkinId, ThemeMode } from "./skins";

/**
 * Install-time identity paths. The generator writes every file below; keep
 * these names in sync with apps/web/scripts/generate-icons.py and the pre-paint
 * script in index.html. A manifest is content-specific, so changing the link at
 * runtime is safe: the installed icon still belongs to the OS, not the page.
 */
export function manifestPath(skin: SkinId, mode: ThemeMode) {
  return `/manifests/${skin}-${mode}.webmanifest`;
}

export function pwaIconPath(skin: SkinId, mode: ThemeMode, size: 192 | 512) {
  return `/icons/pwa/wordkeep-${skin}-${mode}-${size}.png`;
}

export function pwaMaskableIconPath(skin: SkinId, mode: ThemeMode) {
  return `/icons/pwa/wordkeep-${skin}-${mode}-maskable-512.png`;
}

export function appleTouchIconPath(skin: SkinId, mode: ThemeMode) {
  return `/icons/pwa/apple-touch-${skin}-${mode}.png`;
}
