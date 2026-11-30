/**
 * Phone numbers for Canada and the United States, which share the North American Numbering
 * Plan (+1). Numbers are stored in E.164 form ("+14165550123") and formatted for display.
 */

export type PhoneResult = { valid: true; e164: string } | { valid: false; reason: string };

const NANP = /^([2-9]\d{2})([2-9]\d{2})(\d{4})$/;

export function normalizeNanpPhone(input: string): PhoneResult {
  const trimmed = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) {
    return { valid: false, reason: 'Phone numbers may contain only digits, spaces, (), - and a leading +' };
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  const match = NANP.exec(digits);
  if (!match) {
    return { valid: false, reason: 'Enter a 10-digit North American phone number, e.g. 416-555-0123' };
  }
  return { valid: true, e164: `+1${digits}` };
}

/** "+14165550123" -> "(416) 555-0123". Returns the input unchanged if it is not a +1 number. */
export function formatNanpPhone(e164: string): string {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : e164;
}
