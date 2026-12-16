"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AddressDetails } from '@/lib/location/address-details';

export type VerifiedLocation = {
  countryCode: string;
  country: string;
  region: string;
  city: string;
  postalCode: string;
  coarseLatitude: number | null;
  coarseLongitude: number | null;
  accuracyMeters: number | null;
};

type ResolveResponse = {
  location?: VerifiedLocation;
  token?: string;
  error?: string;
};

export function useVerifiedMarketLocation(autoRequest = true) {
  const requested = useRef(false);
  const [location, setLocation] = useState<VerifiedLocation | null>(null);
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [addressDraft, setAddressDetails] = useState<AddressDetails | null>(null);

  const requestLocation = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // A missing GPS fix must not prevent server-verified IP location resolution.
      const position = navigator.geolocation ? await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 15_000,
          maximumAge: 5 * 60_000,
        });
      }).catch(() => null) : null;
      const response = await fetch("/api/location/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify(position ? {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        } : {}),
      });
      const payload = (await response.json().catch(() => ({}))) as ResolveResponse;
      if (!response.ok || !payload.location || !payload.token) {
        throw new Error(payload.error || "Location could not be verified.");
      }
      setLocation(payload.location);
      setToken(payload.token);
      return { location: payload.location, token: payload.token };
    } catch (cause) {
      const denied = typeof cause === "object" && cause !== null && "code" in cause && cause.code === 1;
      setError(denied ? "Location permission is required to use the marketplace." : cause instanceof Error ? cause.message : "Location could not be verified.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!autoRequest || requested.current) return;
    requested.current = true;
    void requestLocation();
  }, [autoRequest, requestLocation]);

  const addressDetails: AddressDetails = addressDraft && addressDraft.countryCode === location?.countryCode ? addressDraft : {
    city: location?.city || '', region: location?.region || '', postalCode: '', countryCode: location?.countryCode || 'IE',
  };
  return { addressDetails, setAddressDetails, location, token, loading, error, requestLocation };
}
