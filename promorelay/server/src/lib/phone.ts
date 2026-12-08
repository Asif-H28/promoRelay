import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

export type PhoneResult = { ok: true; phone: string } | { ok: false; reason: string };

/**
 * Turns whatever is in a spreadsheet cell into the digits-only international
 * format the Cloud API expects, e.g. "098765 43210" -> "919876543210".
 */
export function normalizePhone(input: unknown, defaultCountry: CountryCode): PhoneResult {
  const raw = String(input ?? '')
    .trim()
    .replace(/^'+/, ''); // Excel's "force text" prefix
  if (!raw) return { ok: false, reason: 'No phone number' };

  const digits = raw.replace(/\D/g, '');
  if (!digits) return { ok: false, reason: 'No digits in phone number' };

  let candidate = digits;
  if (raw.startsWith('+')) candidate = `+${digits}`;
  else if (digits.startsWith('00')) candidate = `+${digits.slice(2)}`;

  let parsed = parsePhoneNumberFromString(candidate, defaultCountry);
  // "919876543210": country code written without the plus sign.
  if ((!parsed || !parsed.isValid()) && !candidate.startsWith('+')) {
    const international = parsePhoneNumberFromString(`+${digits}`);
    if (international?.isValid()) parsed = international;
  }

  if (!parsed || !parsed.isValid()) return { ok: false, reason: 'Not a valid phone number' };
  if (parsed.getType() === 'FIXED_LINE') return { ok: false, reason: 'Landline number' };

  return { ok: true, phone: parsed.number.slice(1) };
}
