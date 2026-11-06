const STORAGE_KEY = "wordkeep:phone-video-import";
const REQUEST_KEY = "wordkeep:phone-video-import-request";

export type PhoneImportState = {
  importId: string;
  filename: string;
  size: number;
  lastModified: number;
  sourceTitle: string | null;
  savedAt: string;
};

/**
 * A create request can succeed on the server while its response is lost. The
 * client request id is idempotent, so keep it until the create response comes
 * back. Without this, a lost response would leave an invisible active import
 * and every fresh attempt would hit the active-import unique index.
 */
export type PhoneImportRequest = {
  clientRequestId: string;
  filename: string;
  size: number;
  lastModified: number;
  deviceName: string;
  savedAt: string;
};

/**
 * The File handle itself cannot be persisted on Android Chrome, so the resume
 * state only records enough identity to check that the user picked the same
 * film again.
 */
export function loadPhoneImportState(): PhoneImportState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PhoneImportState>;
    if (
      typeof parsed.importId !== "string"
      || typeof parsed.filename !== "string"
      || typeof parsed.size !== "number"
      || typeof parsed.lastModified !== "number"
    ) {
      return null;
    }
    return {
      importId: parsed.importId,
      filename: parsed.filename,
      size: parsed.size,
      lastModified: parsed.lastModified,
      sourceTitle: typeof parsed.sourceTitle === "string" ? parsed.sourceTitle : null,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function savePhoneImportState(state: PhoneImportState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode or a full quota must not break an import.
  }
}

export function clearPhoneImportState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

export function stateMatchesFile(state: PhoneImportState, file: File): boolean {
  return state.filename === file.name
    && state.size === file.size
    && state.lastModified === file.lastModified;
}

export function loadPhoneImportRequest(): PhoneImportRequest | null {
  try {
    const raw = window.localStorage.getItem(REQUEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PhoneImportRequest>;
    if (
      typeof parsed.clientRequestId !== "string"
      || typeof parsed.filename !== "string"
      || typeof parsed.size !== "number"
      || typeof parsed.lastModified !== "number"
      || typeof parsed.deviceName !== "string"
    ) {
      return null;
    }
    return {
      clientRequestId: parsed.clientRequestId,
      filename: parsed.filename,
      size: parsed.size,
      lastModified: parsed.lastModified,
      deviceName: parsed.deviceName,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function savePhoneImportRequest(request: PhoneImportRequest): void {
  try {
    window.localStorage.setItem(REQUEST_KEY, JSON.stringify(request));
  } catch {
    // Private mode or a full quota must not break an import.
  }
}

export function clearPhoneImportRequest(): void {
  try {
    window.localStorage.removeItem(REQUEST_KEY);
  } catch {
    // Ignore.
  }
}

export function requestMatchesFile(
  request: PhoneImportRequest,
  file: File,
  deviceName: string,
): boolean {
  return request.filename === file.name
    && request.size === file.size
    && request.lastModified === file.lastModified
    && request.deviceName === deviceName;
}
