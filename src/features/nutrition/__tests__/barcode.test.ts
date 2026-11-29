import { hasValidCheckDigit, normalizeBarcode } from '../barcode';

describe('normalizeBarcode', () => {
  it('accepts real UPC-A, EAN-13 and EAN-8 codes', () => {
    expect(normalizeBarcode('049000028911')).toBe('049000028911'); // UPC-A
    expect(normalizeBarcode('5449000000996')).toBe('5449000000996'); // EAN-13
    expect(normalizeBarcode('96385074')).toBe('96385074'); // EAN-8
  });

  it('ignores spaces and dashes people type', () => {
    expect(normalizeBarcode(' 0 49000-02891 1 ')).toBe('049000028911');
  });

  it('catches a mistyped digit with the check digit', () => {
    expect(normalizeBarcode('049000028912')).toBeNull();
    expect(normalizeBarcode('5449000000997')).toBeNull();
  });

  it('rejects letters and impossible lengths', () => {
    expect(normalizeBarcode('04900002891A')).toBeNull();
    expect(normalizeBarcode('12345')).toBeNull();
    expect(normalizeBarcode('1234567890')).toBeNull();
    expect(normalizeBarcode('')).toBeNull();
  });

  it('accepts short UPC-E codes as printed', () => {
    expect(normalizeBarcode('425261')).toBe('425261');
  });
});

describe('hasValidCheckDigit', () => {
  it('matches the GS1 rule', () => {
    expect(hasValidCheckDigit('036000291452')).toBe(true);
    expect(hasValidCheckDigit('036000291453')).toBe(false);
  });
});
