'use client';
import { AddressAutocomplete } from './AddressAutocomplete';
import type { AddressDetails } from '@/lib/location/address-details';
import { formatPostalCode } from '@/lib/location/address-details';

export function AddressDetailsFields({ address, onAddressChange, details, onDetailsChange }: {
  address: string; onAddressChange: (value: string) => void;
  details: AddressDetails; onDetailsChange: (value: AddressDetails) => void;
}) {
  const isIreland = details.countryCode === 'IE';
  return <div className="space-y-3">
    <AddressAutocomplete value={address} country={details.countryCode || 'IE'} onChange={value => {
      onAddressChange(value);
      onDetailsChange({ ...details, postalCode: '' });
    }} onSelect={item => onDetailsChange({ city: item.city, region: item.region, postalCode: item.postalCode, countryCode: item.countryCode })} />
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {(['city', 'region', 'postalCode'] as const).map(key => <label key={key} className="block text-sm font-medium text-gray-700">
        {key === 'city' ? 'Town / city' : key === 'region' ? (isIreland ? 'County' : 'State / region') : (isIreland ? 'Eircode (optional)' : 'Postal code (optional)')}
        <input value={details[key]} onChange={event => onDetailsChange({ ...details, [key]: event.target.value })}
          onBlur={() => key === 'postalCode' && onDetailsChange({ ...details, postalCode: formatPostalCode(details.postalCode, details.countryCode) })}
          autoComplete={key === 'postalCode' ? 'postal-code' : key === 'city' ? 'address-level2' : 'address-level1'}
          className="mt-1 h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-base text-gray-900" />
      </label>)}
    </div>
    <p className="text-xs text-gray-500">Check the selected address details. You can correct them or enter them manually. Your device location only verifies your marketplace country.</p>
  </div>;
}
