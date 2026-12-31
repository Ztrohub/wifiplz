import { QRCodeSVG } from 'qrcode.react';
import { Modal, useCopy } from './components.jsx';
import { Icon } from './icons.jsx';
import { useToast } from './state.jsx';
import { wifiString } from './wifi.js';

// Mounted once in the app shell, so the QR popup is centered on the page, not inside a post card. `qr` is a post.
export default function QrLayer() {
  const { qr, closeQr } = useToast();
  const copy = useCopy();
  if (!qr) return null;

  return (
    <Modal open onClose={closeQr} title={`Join ${qr.ssid}`}>
      <div className="qr-wrap">
        <div className="qr-box">
          <QRCodeSVG value={wifiString(qr)} size={240} level="M" bgColor="#ffffff" fgColor="#1f2a2e" />
        </div>
        <p className="muted small center">
          {qr.security === 'portal'
            ? 'Scan with a phone camera to join, then enter the password on the login page that opens.'
            : 'Scan with a phone camera to connect.'}
        </p>
        {qr.password && <button type="button" className="btn primary" onClick={() => copy(qr.password, 'Password')}><Icon name="copy" /> Copy password</button>}
      </div>
    </Modal>
  );
}
