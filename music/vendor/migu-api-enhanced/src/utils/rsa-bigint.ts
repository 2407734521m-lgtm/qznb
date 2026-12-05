// BigInt PKCS#1 v1.5 RSA public-key encryption with the same interface as the
// upstream rsalib RSAKey (setPublic(modulusHex, exponentHex); encrypt(text) -> hex).
// The upstream rsalib rewrites globalThis.navigator/window and depends on crypto-js;
// this replacement is self-contained and uses WebCrypto randomness. WebCrypto has no
// PKCS#1 v1.5 encryption, hence the manual modexp (the public exponent is small).

const bytesToBigInt = (bytes: Uint8Array): bigint => {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return value;
};

const bigIntToBytes = (value: bigint, length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    bytes[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return bytes;
};

const modPow = (base: bigint, exponent: bigint, modulus: bigint): bigint => {
  let result = 1n;
  let factor = base % modulus;
  let exp = exponent;
  while (exp > 0n) {
    if (exp & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
    exp >>= 1n;
  }
  return result;
};

const randomNonZeroBytes = (length: number): Uint8Array => {
  const bytes = new Uint8Array(length);
  let filled = 0;
  while (filled < length) {
    const chunk = new Uint8Array(length - filled);
    crypto.getRandomValues(chunk);
    for (const byte of chunk) {
      if (byte !== 0) {
        bytes[filled] = byte;
        filled += 1;
      }
    }
  }
  return bytes;
};

export class RSAKey {
  private modulus: bigint = 0n;
  private exponent: bigint = 0n;
  private modulusBytes: number = 0;

  setPublic(modulusHex: string, exponentHex: string): void {
    const cleanModulus = String(modulusHex || "").replace(/^0x/i, "");
    const cleanExponent = String(exponentHex || "").replace(/^0x/i, "");
    this.modulus = BigInt(`0x${cleanModulus || "0"}`);
    this.exponent = BigInt(`0x${cleanExponent || "0"}`);
    this.modulusBytes = Math.ceil(cleanModulus.replace(/^0+/, "").length / 2) || Math.ceil(cleanModulus.length / 2);
    // Upstream moduli arrive with a leading 00 byte (258 hex chars for 1024-bit);
    // the encoded message length is the modulus byte length without that pad byte
    // when the value itself fits, matching rsalib's output length.
    const valueBytes = Math.ceil(this.modulus.toString(16).length / 2);
    this.modulusBytes = Math.max(valueBytes, 1);
  }

  encrypt(text: string): string | null {
    if (!this.modulus || !this.exponent || this.modulusBytes < 11) return null;
    const message = new TextEncoder().encode(String(text));
    const paddingLength = this.modulusBytes - message.length - 3;
    if (paddingLength < 8) return null;
    const encoded = new Uint8Array(this.modulusBytes);
    encoded[0] = 0x00;
    encoded[1] = 0x02;
    encoded.set(randomNonZeroBytes(paddingLength), 2);
    encoded[2 + paddingLength] = 0x00;
    encoded.set(message, 3 + paddingLength);
    const cipher = modPow(bytesToBigInt(encoded), this.exponent, this.modulus);
    return Array.from(bigIntToBytes(cipher, this.modulusBytes), byte => byte.toString(16).padStart(2, "0")).join("");
  }
}
