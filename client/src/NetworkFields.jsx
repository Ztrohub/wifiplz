import { Icon } from './icons.jsx';
import { SECURITY_TYPES, usernameOptional } from './wifi.js';

// The network part of the share form and the edit popup: how people connect, SSID, password and username.
export default function NetworkFields({ value, onChange, errors = {} }) {
  const { ssid, security, password, usesUsername, username } = value;
  const needsUsername = security === 'enterprise' || (security !== 'open' && usesUsername);
  const input = (field, props) => (
    <input
      value={value[field]}
      onChange={(e) => onChange({ [field]: e.target.value })}
      className={errors[field] ? 'invalid' : ''}
      aria-invalid={!!errors[field]}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      {...props}
    />
  );

  return (
    <>
      <fieldset className="field type-field">
        <legend>How do people connect?</legend>
        <div className="type-grid">
          {SECURITY_TYPES.map((t) => (
            <label key={t.id} className={`type-option ${security === t.id ? 'on' : ''}`}>
              <input type="radio" name="security" value={t.id} checked={security === t.id} onChange={() => onChange({ security: t.id, usesUsername: false })} />
              <Icon name={t.icon} />
              <span>
                <strong>{t.name}</strong>
                <small>{t.hint}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>Network name (SSID)</span>
        {input('ssid', { placeholder: 'e.g. Eiffel_Guest', maxLength: 32 })}
        {errors.ssid && <small className="error">{errors.ssid}</small>}
      </label>

      {usernameOptional(value) && (
        <label className="switch-row">
          <input type="checkbox" role="switch" checked={usesUsername} onChange={(e) => onChange({ usesUsername: e.target.checked })} />
          <span>
            <strong>It also asks for a username</strong>
            <small className="muted">Turn on if a password or code alone is not enough.</small>
          </span>
        </label>
      )}

      {needsUsername && (
        <label className="field">
          <span>Username</span>
          {input('username', { placeholder: 'Wi-Fi username', maxLength: 64 })}
          {errors.username && <small className="error">{errors.username}</small>}
        </label>
      )}

      {security !== 'open' && (
        <label className="field">
          <span>{security === 'portal' ? 'Password or code' : 'Wi-Fi password'}</span>
          {input('password', { placeholder: 'Password', maxLength: 128 })}
          {errors.password && <small className="error">{errors.password}</small>}
        </label>
      )}
    </>
  );
}
