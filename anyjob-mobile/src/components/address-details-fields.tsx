import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { AddressAutocomplete } from './address-autocomplete';
import { Field } from './ui';
import { formatPostalCode, type AddressDetails } from '@/lib/location/address-details';

export function useAddressDetails(location: { countryCode: string; city: string; region: string } | null, saved?: { city: string; postalCode: string }) {
  const [draft, onChange] = useState<AddressDetails | null>(null);
  const details: AddressDetails = draft && draft.countryCode === location?.countryCode ? draft : {
    countryCode: location?.countryCode || 'IE', city: saved?.city || location?.city || '', region: location?.region || '', postalCode: saved?.postalCode || '',
  };
  return { details, onChange };
}
export function AddressDetailsFields({ address, onAddressChange, details, onChange }: {
  address: string; onAddressChange: (value: string) => void; details: AddressDetails; onChange: (value: AddressDetails) => void;
}) {
  return <View style={{ gap: 12 }}>
    <AddressAutocomplete value={address} country={details.countryCode} onChangeText={value => { onAddressChange(value); onChange({ ...details, postalCode: '' }); }} onSelect={item => onChange({ city: item.city, region: item.region, postalCode: item.postalCode, countryCode: item.countryCode })} />
    <Field label="Town / city" value={details.city} onChangeText={city => onChange({ ...details, city })} />
    <Field label={details.countryCode === 'IE' ? 'County' : 'State / region'} value={details.region} onChangeText={region => onChange({ ...details, region })} />
    <Field label={details.countryCode === 'IE' ? 'Eircode (optional)' : 'Postal code (optional)'} value={details.postalCode} autoCapitalize="characters" onChangeText={postalCode => onChange({ ...details, postalCode })} onBlur={() => onChange({ ...details, postalCode: formatPostalCode(details.postalCode, details.countryCode) })} />
    <Text style={{ fontSize: 12 }}>Check the address details. You can correct them or enter them manually. Device location verifies your marketplace country.</Text>
  </View>;
}
