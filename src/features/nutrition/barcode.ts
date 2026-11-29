// Grocery barcodes (UPC and EAN) for typing one in by hand.

/**
 * Cleans a typed barcode, or returns null when it can't be a real one: UPC-E
 * (6 to 8 digits as printed), EAN-8, UPC-A (12), EAN-13 or GTIN-14, with a
 * valid check digit when the full code is there. Catches most typos.
 */
export function normalizeBarcode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 6 || digits.length === 7) return digits; // UPC-E without its check digit
  if (![8, 12, 13, 14].includes(digits.length)) return null;
  return hasValidCheckDigit(digits) ? digits : null;
}

/** GS1 check digit: weights 3 and 1 alternate from the right, skipping the check digit. */
export function hasValidCheckDigit(code: string): boolean {
  const body = code.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  return (10 - (sum % 10)) % 10 === Number(code.at(-1));
}
