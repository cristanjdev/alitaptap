import { useId, useState, type FormEvent } from 'react';
import { REPORT_REASONS, type ReportReason, type ReportTarget } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { Dialog } from './Dialog.tsx';

export interface ReportRequest {
  target: ReportTarget;
  targetId: string | null;
}

/** Report a memorial, its photo or one message. A person reviews it, usually within a day. */
export function ReportDialog({ slug, request, onClose }: { slug: string; request: ReportRequest | null; onClose: () => void }) {
  const { t } = useT();
  const titleId = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  const close = () => {
    setReason(null);
    setDetails('');
    setState('idle');
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!request || !reason) return;
    setState('sending');
    try {
      await api.report(slug, request.target, request.targetId, reason, details);
      setState('sent');
    } catch (cause) {
      setError(t(`errors.${errorKey(cause)}`));
      setState('error');
    }
  };

  return (
    <Dialog open={request !== null} onClose={close} labelledBy={titleId}>
      {request && (
        <div className="dialog-body">
          <h2 id={titleId}>{t(`report.title.${request.target}`)}</h2>
          {state === 'sent' ? (
            <>
              <p role="status">{t('report.thanks')}</p>
              <div className="dialog-actions">
                <button type="button" className="btn btn-dark" onClick={close} autoFocus>{t('report.close')}</button>
              </div>
            </>
          ) : (
            <form onSubmit={submit}>
              <p className="muted">{t('report.intro')}</p>
              <fieldset className="reasons">
                <legend>{t('report.reasonLabel')}</legend>
                {REPORT_REASONS.map((r) => (
                  <label key={r} className="radio">
                    <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} required />
                    <span>{t(`report.reasons.${r}`)}</span>
                  </label>
                ))}
              </fieldset>
              <label className="field-label" htmlFor={`${titleId}-details`}>{t('report.details')}</label>
              <textarea
                id={`${titleId}-details`}
                rows={3}
                maxLength={500}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
              />
              {state === 'error' && <p className="form-error" role="alert">{error}</p>}
              <div className="dialog-actions">
                <button type="button" className="btn btn-outline" onClick={close}>{t('report.cancel')}</button>
                <button type="submit" className="btn btn-dark" disabled={!reason || state === 'sending'}>
                  {state === 'sending' ? t('report.sending') : t('report.send')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </Dialog>
  );
}
