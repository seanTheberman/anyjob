export type AddressDetails = { city: string; region: string; postalCode: string; countryCode: string };
export type AddressSuggestion = AddressDetails & { id: string; label: string };

export function formatPostalCode(value: string, countryCode: string) {
  const trimmed = value.trim();
  if (countryCode !== 'IE') return trimmed;
  if (/^(n\/a|not available)$/i.test(trimmed)) return '';
  const compact = trimmed.toUpperCase().replace(/\s/g, '');
  return compact.length === 7 ? `${compact.slice(0, 3)} ${compact.slice(3)}` : compact;
}

export function validateAddressDetails(value: unknown, countryCode: string): AddressDetails {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Enter the address details.');
  const row = value as Record<string, unknown>;
  const field = (key: string, max: number) => {
    if (typeof row[key] !== 'string' || row[key].length > max) throw new Error('Check the address details.');
    return row[key].trim();
  };
  const country = field('countryCode', 2).toUpperCase();
  if (country !== countryCode) throw new Error('Choose an address in your verified marketplace country.');
  const city = field('city', 120), region = field('region', 120);
  if (!city) throw new Error('Enter the address town or city.');
  const postalCode = formatPostalCode(field('postalCode', 30), country);
  // D6W is the sole routing key that does not use a letter followed by two digits.
  if (country === 'IE' && postalCode && !/^(?:[AC-FHKNPRTV-Y]\d{2}|D6W) [0-9AC-FHKNPRTV-Y]{4}$/.test(postalCode)) {
    throw new Error('Enter a complete Eircode, for example D02 AD92, or leave it blank if unknown.');
  }
  return { city, region, postalCode, countryCode: country };
}
