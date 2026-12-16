import { useEffect, useId, useState } from 'react';
import { manilaDay } from '../../shared/dates.ts';
import { nextReminder } from '../../shared/reminders.ts';
import type { Memorial } from '../../shared/types.ts';
import { api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { longDate } from '../lib/format.ts';

/**
 * "Email me on these dates", under a memorial's marked dates, for its owner and family
 * (plan: reminders, "opt-in only, with proof of consent"). Ticking it records the sentence
 * shown beside it, word for word, with the time.
 */
export function ReminderSwitch({ memorial }: { memorial: Memorial }) {
  const { t, lang } = useT();
  const { slug, name } = memorial;
  const switchId = useId();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api.reminder(slug).then(
      (state) => live && setOn(state.on),
      () => live && setOn(null),
    );
    return () => {
      live = false;
    };
  }, [slug]);

  const next = nextReminder(memorial, manilaDay());
  // Nothing to switch on when no marked date comes again; still offer "off" to someone who has it on.
  if (on === null || (!next && !on)) return null;

  const change = async (value: boolean) => {
    setBusy(true);
    setError('');
    try {
      setOn((await api.setReminder(slug, value, lang)).on);
    } catch (cause) {
      setError(t(`errors.${errorKey(cause)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="reminder-box">
      <div className="reminder-row">
        <div className="reminder-copy">
          <label htmlFor={switchId} className="reminder-title">
            {t('reminders.toggle')}
          </label>
          <p className="reminder-hint">{t('reminders.consent', { name })}</p>
          {on && next && (
            <p className="reminder-next">
              {t('reminders.next', {
                dates: next.kinds.map((kind) => t(`dates.${kind}`)).join(', '),
                date: longDate(next.day, lang),
              })}
            </p>
          )}
          {next && (
            <a className="reminder-example" href={api.reminderExampleUrl(slug, lang)} target="_blank" rel="noopener">
              {t('reminders.example')} ↗
            </a>
          )}
        </div>
        <label className="reminder-switch" htmlFor={switchId}>
          <input
            id={switchId}
            type="checkbox"
            role="switch"
            className="reminder-switch-input"
            checked={on}
            disabled={busy}
            onChange={(e) => void change(e.target.checked)}
          />
          <span className="reminder-switch-track" aria-hidden="true" />
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
