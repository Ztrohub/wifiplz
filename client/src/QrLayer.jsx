import { QRCodeSVG } from 'qrcode.react';
import { Modal, copyText, wifiString } from './components.jsx';
import { useToast } from './state.jsx';

// Mounted once in the app shell, so the QR popup is centered on the page, not inside a post card.
export default function QrLayer() {
  const { qr, closeQr, toast } = useToast();
  if (!qr) return null;

  const handleCopy = async () => {
    const ok = await copyText(qr.password);
    toast(
      ok
        ? { type: 'success', title: 'Copied', message: 'Password is on your clipboard.', icon: '📋' }
        : { type: 'error', title: 'Copy failed', message: 'Select the text and copy it manually.' }
    );
  };

  return (
    <Modal open onClose={closeQr} title={`Scan to join · ${qr.ssid}`}>
      <div className="qr-wrap">
        <div className="qr-box">
          <QRCodeSVG value={wifiString(qr.ssid, qr.password)} size={240} level="M" bgColor="#ffffff" fgColor="#1f2a2e" />
        </div>
        <p className="muted small">Point a phone camera at the code to connect automatically.</p>
        <button className="btn primary" onClick={handleCopy}>📋 Copy password</button>
      </div>
    </Modal>
  );
}
