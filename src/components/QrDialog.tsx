import { useEffect, useId, useState } from 'react';
import { api } from '../api.ts';
import { useT } from '../i18n.ts';
import { Dialog } from './Dialog.tsx';

/** A printable QR code for a memorial link. The qrcode library loads only when opened. */
export function QrDialog({ open, onClose, url, name, slug }: { open: boolean; onClose: () => void; url: string; name: string; slug: string }) {
  const { t } = useT();
  const titleId = useId();
  const [generated, setGenerated] = useState<{ url: string; dataUrl: string } | null>(null);
  const dataUrl = generated?.url === url ? generated.dataUrl : null;

  useEffect(() => {
    if (!open || dataUrl) return;
    let live = true;
    void import('qrcode').then(async (QRCode) => {
      const made = await QRCode.toDataURL(url, {
        width: 640,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#3A2E28', light: '#FFFFFF' },
      });
      if (live) setGenerated({ url, dataUrl: made });
    });
    return () => {
      live = false;
    };
  }, [open, url, dataUrl]);

  return (
    <Dialog open={open} onClose={onClose} labelledBy={titleId}>
      <div className="dialog-body qr-body">
        <h2 id={titleId}>{t('memorial.qrTitle', { name })}</h2>
        <p className="muted">{t('memorial.qrBody')}</p>
        <div className="qr-frame">{dataUrl && <img src={dataUrl} width={240} height={240} alt="" />}</div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-outline" onClick={onClose}>{t('memorial.close')}</button>
          {dataUrl && (
            <a className="btn btn-dark" href={dataUrl} download={`alitaptap-${slug}-qr.png`} onClick={() => api.event('qr_download', slug)}>
              {t('memorial.qrDownload')}
            </a>
          )}
        </div>
      </div>
    </Dialog>
  );
}
