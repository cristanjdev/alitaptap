import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { MESSAGE_MAX, NAME_MAX, screenMessage } from '../../shared/screening.ts';
import type { MemorialMessage } from '../../shared/types.ts';
import { ApiError, api, errorKey } from '../api.ts';
import { useT } from '../i18n.ts';
import { relativeDay } from '../lib/format.ts';
import { ropeDip, ropeSag } from '../lib/lantern-ropes.ts';
import { tagRopes, tagsOnRope } from '../lib/remembrance.ts';
import { Rope } from './LanternRopes.tsx';

/** No two neighbours lean the same way. */
const LEANS = [1.2, -1, 1.5, -1.3, 0.8];

interface MessageTagsProps {
  slug: string;
  messages: readonly MemorialMessage[];
  onPosted: (message: MemorialMessage) => void;
  /** The button on each message: the family hides it, a visitor reports it. */
  action: (message: MemorialMessage, who: string) => ReactNode;
}

/** The messages as paper tags tied to ropes across the page. The first tag is the visitor's own to write. */
export function MessageTags({ slug, messages, onPosted, action }: MessageTagsProps) {
  const { t, lang } = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ width: 358, across: 390 });
  const [hungNow, setHungNow] = useState<string | null>(null);

  useLayoutEffect(() => {
    const box = boxRef.current!;
    const measure = () => {
      const next = { width: box.clientWidth, across: document.documentElement.clientWidth };
      if (next.width > 0) setPlace((old) => (old.width === next.width && old.across === next.across ? old : next));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const { width, across } = place;
  const each = tagsOnRope(width);
  const room = width / each;
  // On a phone there is room to write only when the tag has the rope to itself.
  const first = each > 2 ? 1 : 2;
  const from = (across - width) / 2;
  const style = { '--sag': `${ropeSag(across)}px`, '--across': `${across}px`, '--from': `${-from}px` } as CSSProperties;

  let leaning = 0;
  return (
    <div className="message-ropes" ref={boxRef} style={style}>
      {tagRopes(messages, each, first).map((tags, row) => {
        const taken = tags.reduce((sum, tag) => sum + tag.span, row === 0 ? first : 0);
        let at = from + (width - taken * room) / 2;
        const hang = (span: number): CSSProperties => {
          const down = ropeDip(at + (span * room) / 2, across);
          at += span * room;
          return { width: span * room, paddingTop: down };
        };
        return (
          <div className="message-rope" key={row}>
            <Rope />
            <ul>
              {row === 0 && (
                <li style={hang(first)}>
                  <div className="paper-tag is-writing">
                    <WritingTag
                      slug={slug}
                      onPosted={(message) => {
                        setHungNow(message.id);
                        onPosted(message);
                      }}
                    />
                  </div>
                </li>
              )}
              {tags.map(({ item, span }) => {
                const who = item.name ?? t('memorial.anonymous');
                const lean = LEANS[leaning++ % LEANS.length]! / span;
                return (
                  <li key={item.id} style={hang(span)}>
                    <div className={item.id === hungNow ? 'paper-tag is-new' : 'paper-tag'} style={{ '--lean': `${lean}deg` } as CSSProperties}>
                      <div className="paper-tag-face">
                        <p>{item.text}</p>
                        <div className="paper-tag-signed">
                          <strong>{who}</strong>
                          <time dateTime={item.createdAt}>
                            {relativeDay(item.createdAt, lang, { today: t('time.today'), yesterday: t('time.yesterday') })}
                          </time>
                          {action(item, who)}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Asks for a name only once something is being written. */
function WritingTag({ slug, onPosted }: { slug: string; onPosted: (message: MemorialMessage) => void }) {
  const { t } = useT();
  const id = useId();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const left = MESSAGE_MAX - [...text].length;
  const rejected = (reason: string) => t(`memorial.rejected.${reason}`, { max: MESSAGE_MAX });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const local = screenMessage(text, name);
    if (!local.ok) return setFeedback({ ok: false, text: rejected(local.reason) });
    setPosting(true);
    setFeedback(null);
    try {
      const result = await api.message(slug, text, name);
      if (result.message) onPosted(result.message);
      setText('');
      setFeedback({ ok: true, text: result.status === 'visible' ? t('memorial.posted') : t('memorial.held') });
    } catch (error) {
      const reason = error instanceof ApiError && error.code === 'rejected' ? error.reason : null;
      setFeedback({ ok: false, text: reason ? rejected(reason) : t(`errors.${errorKey(error)}`) });
    } finally {
      setPosting(false);
    }
  };

  return (
    <form className={text || name ? 'paper-tag-face has-words' : 'paper-tag-face'} onSubmit={submit} noValidate>
      <label htmlFor={`${id}-text`} className="visually-hidden">{t('memorial.leaveMessage')}</label>
      <textarea
        id={`${id}-text`}
        rows={2}
        placeholder={t('memorial.messagePlaceholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-describedby={`${id}-left`}
      />
      <div className="paper-tag-name">
        <label htmlFor={`${id}-name`} className="visually-hidden">{t('memorial.yourName')}</label>
        <input
          id={`${id}-name`}
          type="text"
          placeholder={t('memorial.yourName')}
          value={name}
          maxLength={NAME_MAX}
          autoComplete="nickname"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <button type="submit" disabled={posting}>{posting ? t('memorial.posting') : t('memorial.post')}</button>
      {/* Said only when it is nearly full. */}
      <p id={`${id}-left`} className={left <= 100 ? (left < 0 ? 'is-wrong' : undefined) : 'visually-hidden'}>
        {t('memorial.charsLeft', { count: left })}
      </p>
      {feedback && <p className={feedback.ok ? undefined : 'is-wrong'} role={feedback.ok ? 'status' : 'alert'}>{feedback.text}</p>}
    </form>
  );
}
