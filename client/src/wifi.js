// Pure rules about network types and QR codes. No imports, so they can be tested without a browser.

export const SECURITY_TYPES = [
  { id: 'wpa', icon: 'lock', name: 'Password', hint: 'Your phone asks for a password.' },
  { id: 'open', icon: 'open', name: 'No password', hint: 'Anyone can join.' },
  { id: 'portal', icon: 'globe', name: 'Login page', hint: 'A web page asks for a code or login after joining.' },
  { id: 'enterprise', icon: 'id', name: 'Username and password', hint: 'Your phone asks for both.' },
];

const escapeWifi = (s) => s.replace(/([\\;,":])/g, '\\$1');

// Text of a Wi-Fi QR code. Null when a code cannot join the network: phones do not agree on how to read
// codes for networks that ask for a username.
export function wifiString({ ssid, password, security = 'wpa', usesUsername = false }) {
  if (security === 'enterprise' || (security === 'wpa' && usesUsername)) return null;
  if (security === 'open' || security === 'portal') return `WIFI:T:nopass;S:${escapeWifi(ssid)};;`;
  return `WIFI:T:WPA;S:${escapeWifi(ssid)};P:${escapeWifi(password)};;`;
}

// Whether the form shows the "uses a username" switch. A password network only has it on older posts.
export const usernameOptional = ({ security, usesUsername }) => security === 'portal' || (security === 'wpa' && usesUsername);

// Problems in the network part of the share and edit forms, by field.
export function networkErrors({ ssid, security, password, usesUsername, username }) {
  const errors = {};
  if (!ssid.trim()) errors.ssid = 'Enter the network name (SSID).';
  if (security === 'open') return errors;
  if (!password) errors.password = 'Enter the password.';
  if ((security === 'enterprise' || usesUsername) && !username.trim()) errors.username = 'Enter the username.';
  return errors;
}

// The network part of a request to the API.
export function networkBody({ ssid, security, password, usesUsername, username }) {
  const withName = security === 'enterprise' || (security !== 'open' && usesUsername);
  return {
    ssid: ssid.trim(),
    security,
    password: security === 'open' ? '' : password,
    usesUsername: withName,
    username: withName ? username.trim() : '',
  };
}
