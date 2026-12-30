import { useEffect, useState } from 'react';
import { api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { monthYear } from '../lib/format.ts';

interface NextDate {
  day: string;
  /** What is remembered that day: "First Year". */
  names: string[];
  /** The same as one sentence, for those who can't see the calendar. */
  sentence: string;
}

/**
 * Whether this person gets an email on the pet's dates, for its owner and family (plan: reminders,
 * "opt-in only, with proof of consent"). Turning it on records the words on the button.
 */
function useReminder(slug: string, family: boolean) {
  const { t, lang } = useT();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!family) return;
    let live = true;
    api.reminder(slug).then(
      (state) => live && setOn(state.on),
      () => live && setOn(null),
    );
    return () => {
      live = false;
    };
  }, [slug, family]);

  /** Shown as soon as it is pressed, and taken back if it could not be kept. */
  const change = async (value: boolean) => {
    setBusy(true);
    setError('');
    setOn(value);
    try {
      setOn((await api.setReminder(slug, value, lang)).on);
    } catch (cause) {
      setOn(!value);
      setError(t(`errors.${errorKey(cause)}`));
    } finally {
      setBusy(false);
    }
  };

  return { on, busy, error, change };
}

/** A page of a calendar on the wall: the pet's next date. The family presses it to be emailed that day. */
export function WallCalendar({ slug, name, family, next }: { slug: string; name: string; family: boolean; next: NextDate | null }) {
  const { t, lang } = useT();
  const { on, busy, error, change } = useReminder(slug, family);
  const [pressed, setPressed] = useState(false);

  const button = on !== null && (
    <button
      type="button"
      className="calendar-press"
      aria-pressed={on}
      aria-label={t('reminders.toggle', { name })}
      disabled={busy}
      onClick={() => {
        setPressed(true);
        void change(!on);
      }}
    >
      {t(on ? 'reminders.on' : 'reminders.consent')}
    </button>
  );

  // Nothing to hang when no marked date comes again; someone who has reminders on can still stop them.
  if (!next) return on ? <div className="calendar-only">{button}</div> : null;

  return (
    <div className="wall-calendar">
      <p className="visually-hidden">{next.sentence}</p>
      <div className="calendar-hung" aria-hidden="true">
        <svg className="calendar-cord" viewBox="0 0 100 14" preserveAspectRatio="none">
          <path d="M12 14L50 1L88 14" />
        </svg>
        <span className="calendar-nail" />
        <div className="calendar-page">
          <span className="calendar-month">{monthYear(next.day, lang)}</span>
          <span className="calendar-day">
            {Number(next.day.slice(8))}
            {on && (
              <svg className={pressed ? 'is-drawn' : undefined} viewBox="0 0 100 80">
                <path pathLength="100" d="M58 6C26 0 4 18 5 42C6 66 32 77 57 74C82 71 97 55 95 36C93 16 70 5 44 9" />
              </svg>
            )}
          </span>
          {next.names.map((day) => <span key={day} className="calendar-name">{day}</span>)}
        </div>
      </div>
      {button}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
