/**
 * Bocado Incógnito · Simulacro Navideño 2026
 * Módulo criptográfico Web Crypto API (AES-256-GCM + PBKDF2-SHA256).
 * Compatible con navegadores modernos (ES Modules) y scripts de verificación en Node.js.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class WebCryptoUnavailableError extends Error {
  constructor(
    message = 'Web Crypto API (crypto.subtle) requiere HTTPS (GitHub Pages) o localhost.'
  ) {
    super(message);
    this.name = 'WebCryptoUnavailableError';
  }
}

export function isWebCryptoAvailable() {
  return Boolean(
    typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      globalThis.crypto.subtle
  );
}

function requireSubtleCrypto() {
  if (!isWebCryptoAvailable()) {
    throw new WebCryptoUnavailableError();
  }
  return globalThis.crypto.subtle;
}

export function normalizeSharedKeyword(input) {
  return String(input || '').trim().toLowerCase().replace(/\s+/g, '');
}

export function normalizeManualToken(input) {
  const compact = String(input || '').trim().replace(/[\s-]+/g, '');
  if (/^[0-9a-fA-F]{64}$/.test(compact) || /^[0-9a-fA-F]{12}$/.test(compact)) {
    return compact.toLowerCase();
  }
  return normalizeSharedKeyword(input);
}

export function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  if (!clean) {
    return new Uint8Array(0);
  }
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  throw new Error('No Base64 decoder available in this environment.');
}

export function base64UrlToBytes(b64url) {
  let normalized = String(b64url || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (!normalized) {
    return new Uint8Array(0);
  }
  const pad = normalized.length % 4;
  if (pad === 2) normalized += '==';
  else if (pad === 3) normalized += '=';
  else if (pad === 1) {
    throw new Error('Invalid base64url length.');
  }
  return base64ToBytes(normalized);
}

export async function sha256Hex(str) {
  const subtle = requireSubtleCrypto();
  const data = textEncoder.encode(String(str ?? ''));
  const digestBuffer = await subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digestBuffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function decryptWithPassword({
  password,
  saltB64,
  ivB64,
  ctB64,
  iterations = 250000,
}) {
  const subtle = requireSubtleCrypto();
  const passwordBytes = textEncoder.encode(String(password ?? ''));
  const saltBytes = base64ToBytes(saltB64);
  const ivBytes = base64ToBytes(ivB64);
  const ctBytes = base64ToBytes(ctB64);

  const keyMaterial = await subtle.importKey(
    'raw',
    passwordBytes,
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const aesKey = await subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  const plaintextBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes },
    aesKey,
    ctBytes
  );

  return textDecoder.decode(plaintextBuffer);
}

export async function decryptWithRawKey({ keyB64Url, ivB64, ctB64 }) {
  const subtle = requireSubtleCrypto();
  const rawKeyBytes = base64UrlToBytes(keyB64Url);
  const ivBytes = base64ToBytes(ivB64);
  const ctBytes = base64ToBytes(ctB64);

  const aesKey = await subtle.importKey(
    'raw',
    rawKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  const plaintextBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes },
    aesKey,
    ctBytes
  );

  return textDecoder.decode(plaintextBuffer);
}
