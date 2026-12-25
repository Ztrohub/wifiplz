import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { api } from './api.js';

// "Use my location" only exists in the Android app. The web app keeps the manual region picker.
export const canUseLocation = () => Capacitor.isNativePlatform();

// Asks for approximate location once, finds the nearest city on the server, and returns it as a region.
// The coordinates are only used for this lookup. They are not stored and not sent anywhere else.
export async function findMyRegion() {
  const status = await Geolocation.requestPermissions({ permissions: ['coarseLocation'] });
  if (status.coarseLocation !== 'granted' && status.location !== 'granted') {
    const err = new Error('Location access is off. Choose your region manually.');
    err.code = 'denied';
    throw err;
  }
  let pos;
  try {
    pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000 });
  } catch (cause) {
    // Permission is granted but no fix came back: usually the GPS / location service is off.
    const err = new Error('Could not read your location. Turn on Location (GPS) in your phone settings, or choose your region manually.');
    err.code = 'gps';
    err.cause = cause;
    throw err;
  }
  const { latitude, longitude } = pos.coords;
  let region;
  try {
    ({ region } = await api(`/geo/nearest?lat=${latitude}&lng=${longitude}`));
  } catch (cause) {
    const err = new Error('Could not reach the server to match your city. Check your connection and try again.');
    err.code = 'server';
    err.cause = cause;
    throw err;
  }
  return {
    countryId: region.countryId,
    stateId: region.stateId,
    cityId: region.cityId,
    country: region.country,
    state: region.state,
    city: region.city,
  };
}
