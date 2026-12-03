export function generateOpaqueTokenHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatQrPayload(tokenId: string, rawToken: string): string {
  return `CG1.${tokenId}.${rawToken}`;
}

export function parseQrPayload(payload: string): { tokenId: string; rawToken: string } | null {
  const trimmed = payload.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'CG1') {
    return null;
  }
  const [, tokenId, rawToken] = parts;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(tokenId) || !/^[a-f0-9]{32,128}$/i.test(rawToken)) {
    return null;
  }
  return { tokenId, rawToken };
}

const TOKEN_STORAGE_PREFIX = 'cg_ephemeral_qr_';

export function saveEphemeralQrSecret(passId: string, payload: string): void {
  try {
    localStorage.setItem(`${TOKEN_STORAGE_PREFIX}${passId}`, payload);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadEphemeralQrSecret(passId: string): string | null {
  try {
    return localStorage.getItem(`${TOKEN_STORAGE_PREFIX}${passId}`);
  } catch {
    return null;
  }
}

export function clearEphemeralQrSecret(passId: string): void {
  try {
    localStorage.removeItem(`${TOKEN_STORAGE_PREFIX}${passId}`);
  } catch {
    // Ignore
  }
}
