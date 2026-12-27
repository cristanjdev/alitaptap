import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { manilaDay } from '../../shared/dates.ts';
import { memorialPath, parkPath, withLang } from '../../shared/paths.ts';
import { parkName, placeName } from '../../shared/places.ts';
import type { MadeMemorial, Memorial } from '../../shared/types.ts';
import { api } from '../api.ts';
import { useT } from '../i18n.ts';
import { lifeYears, longDate } from '../lib/format.ts';
import { useReducedMotion } from '../lib/hooks.ts';
import { portraitUrl } from '../lib/portrait.ts';
import { cardJpeg, cardPng, drawShareCard, keptCard, shareCardBio } from '../lib/share-card.ts';
import { detectQuality } from '../park/quality.ts';
import { Dialog } from './Dialog.tsx';
import { GoldDot } from './GoldDot.tsx';
import { Icon } from './Icon.tsx';

const ShareCardPreview = lazy(() => import('./ShareCardPreview.tsx'));

interface Card {
  /** Null when the card is the saved one on the server, fetched only if shared as a picture. */
  blob: Blob | null;
  url: string;
}

const canShareFiles = (): boolean => {
  try {
    const probe = new File([new Uint8Array(1)], 'card.png', { type: 'image/png' });
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
};

function loadPhoto(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = src;
  return image.decode().then(() => image);
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Shown once on a new memorial's page, or anytime via "Share card": combines the live 3D
 * Rising Capiz Bell-Lantern share card preview, PNG & animated GIF downloads, memorial
 * details, owner links, and quick link-copying into one balanced dusk stage.
 */
export function MadePanel({ memorial, made, onDone }: { memorial: Memorial; made?: MadeMemorial | null; onDone: () => void }) {
  const { t, lang } = useT();
  const { name, slug } = memorial;
  const pending = made?.status === 'pending';
  const quality = useMemo(() => detectQuality(), []);
  const reducedMotion = useReducedMotion();
  const [webglFailed, setWebglFailed] = useState(false);
  const [card, setCard] = useState<Card | null>(null);
  const [copied, setCopied] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [busyPng, setBusyPng] = useState(false);
  const [gifProgress, setGifProgress] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const downloadTitleId = useId();
  const shareFiles = canShareFiles();

  // Cache rendered 3D exports for this memorial so repeat downloads / shares are instant
  const pngCacheRef = useRef<{ key: string; blob: Blob } | null>(null);
  const gifCacheRef = useRef<{ key: string; blob: Blob } | null>(null);

  const canShow3d = quality.webgl2 && !webglFailed && !quality.saveData;
  const canExportGif = quality.webgl2 && !webglFailed;

  const place = placeName(memorial.place);
  const petKind = memorial.breed?.trim() || t(`species.${memorial.species}`);
  const years = lifeYears(memorial, lang);
  const cardLine = shareCardBio({ kind: petKind, place, years });
  const usablePhotoUrl = memorial.photo?.large && !memorial.photo.sensitive ? memorial.photo.large : null;
  const fallbackPortrait = portraitUrl(memorial.species, slug);
  const exportKey = `${slug}|${name}|${cardLine}|${usablePhotoUrl ?? ''}|${memorial.counts.lights}`;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // Keep a lightweight 2D fallback image ready for non-WebGL2 devices or while Three.js loads
  useEffect(() => {
    if (pending) return;
    let live = true;
    let objectUrl: string | null = null;
    const show = (blob: Blob) => {
      objectUrl = URL.createObjectURL(blob);
      if (live) setCard({ blob, url: objectUrl });
    };
    const renderFresh = (photo: HTMLImageElement | null) =>
      drawShareCard({
        name,
        line: cardLine,
        eyebrow: t('made.cardEyebrow'),
        invite: t('memorial.lightFor', { name }),
        photo,
        species: memorial.species,
        seed: slug,
        host: window.location.host,
      })
        .then(cardJpeg)
        .then(show);

    const kept = keptCard(slug);
    if (kept) {
      show(kept);
    } else if (usablePhotoUrl) {
      loadPhoto(usablePhotoUrl)
        .then((img) => renderFresh(img))
        .catch(() => {
          if (live && memorial.photo?.card) setCard({ blob: null, url: memorial.photo.card });
        });
    } else {
      renderFresh(null).catch(() => undefined);
    }
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [pending, slug, name, cardLine, usablePhotoUrl, memorial.species, memorial.photo?.card, t]);

  const pngFileName = `${slug}-alitaptap.png`;
  const gifFileName = `${slug}-alitaptap.gif`;
  const sharePath = memorialPath(slug, lang);
  const shareUrl = `${window.location.origin}${sharePath}`;
  const displayUrl = `${window.location.host}${sharePath}`;

  const build3dInput = () => ({
    name,
    line: cardLine,
    eyebrow: t('made.cardEyebrow'),
    host: window.location.host,
    subtitle: years,
    photoUrl: usablePhotoUrl,
    fallbackPortraitUrl: fallbackPortrait,
    lightsCount: memorial.counts.lights,
  });

  const producePngBlob = async (): Promise<Blob> => {
    if (pngCacheRef.current?.key === exportKey) return pngCacheRef.current.blob;
    if (quality.webgl2 && !webglFailed) {
      try {
        const { renderShareCardPng } = await import('../lib/share-card-3d.ts');
        const blob = await renderShareCardPng(build3dInput());
        pngCacheRef.current = { key: exportKey, blob };
        return blob;
      } catch {
        // Fall through cleanly to 2D PNG if WebGL export fails
      }
    }
    let photo: HTMLImageElement | null = null;
    if (usablePhotoUrl) {
      photo = await loadPhoto(usablePhotoUrl).catch(() => null);
    }
    const canvas = await drawShareCard({
      name,
      line: cardLine,
      eyebrow: t('made.cardEyebrow'),
      invite: t('memorial.lightFor', { name }),
      photo,
      species: memorial.species,
      seed: slug,
      host: window.location.host,
    });
    const blob = await cardPng(canvas);
    pngCacheRef.current = { key: exportKey, blob };
    return blob;
  };

  const downloadPng = async () => {
    if (busyPng || gifProgress !== null) return;
    setBusyPng(true);
    try {
      const blob = await producePngBlob();
      triggerDownload(blob, pngFileName);
      setDownloadOpen(false);
    } catch {
      if (card) {
        const link = document.createElement('a');
        link.href = card.url;
        link.download = `${slug}-alitaptap.jpg`;
        link.click();
        setDownloadOpen(false);
      }
    } finally {
      setBusyPng(false);
    }
  };

  const downloadGif = async () => {
    if (gifProgress !== null || busyPng || !canExportGif) return;
    if (gifCacheRef.current?.key === exportKey) {
      triggerDownload(gifCacheRef.current.blob, gifFileName);
      setDownloadOpen(false);
      return;
    }
    setGifProgress(0);
    try {
      const { renderShareCardGif } = await import('../lib/share-card-3d.ts');
      const blob = await renderShareCardGif(build3dInput(), {
        onProgress: (p) => setGifProgress(Math.max(1, Math.min(99, Math.round(p * 100)))),
      });
      gifCacheRef.current = { key: exportKey, blob };
      triggerDownload(blob, gifFileName);
      setDownloadOpen(false);
    } catch {
      setWebglFailed(true);
    } finally {
      setGifProgress(null);
    }
  };

  const openDownload = () => {
    if (canExportGif) setDownloadOpen(true);
    else void downloadPng();
  };

  const sharePicture = async () => {
    if (busyPng) return;
    setBusyPng(true);
    try {
      const blob = await producePngBlob();
      const file = new File([blob], pngFileName, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: `${name} · Alitaptap`,
        text: `${t('memorial.lightFor', { name })} ${shareUrl}`,
      });
    } catch {
      // Closed the share sheet, or the picture couldn't be generated: nothing to do.
    } finally {
      setBusyPng(false);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      api.event('copy_link', slug);
    } catch {
      window.prompt(t('memorial.copyLink'), shareUrl);
    }
  };

  const hasCard = !pending && (canShow3d || card !== null);

  if (!hasCard) {
    return (
      <section className="made-panel made-panel-pending" aria-labelledby={headingId}>
        <div className="made-panel-pending-head">
          <h2 id={headingId} ref={heading} tabIndex={-1}>
            {pending ? t('made.titlePending', { name }) : made ? t('made.title', { name }) : t('made.cardTitle', { name })}
          </h2>
          <div className="made-panel-pending-links">
            {memorial.isOwner && (
              <>
                <Link className="made-rail-link" to={withLang(`/family/${slug}`, lang)}>
                  {t('memorial.family')}
                </Link>
                <Link className="made-rail-link accent" to={withLang(`/edit/${slug}`, lang)}>
                  {t('memorial.edit')}
                </Link>
              </>
            )}
            <button type="button" className="made-rail-dismiss" onClick={onDone}>
              {t('made.done')}
            </button>
          </div>
        </div>
        <p className="made-panel-copy">{pending ? t(memorial.visibility === 'public' ? 'made.bodyPendingTree' : 'made.bodyPending', { name }) : t('made.body', { name })}</p>
        {made?.photo === 'pending' && <p className="muted made-panel-note">{t('made.photoPending')}</p>}
      </section>
    );
  }

  const today = manilaDay();
  const park = memorial.lantern ? parkName(memorial.lantern.place) : null;
  const visibilityLabel =
    memorial.visibility === 'public'
      ? t('made.details.visibilityPublic')
      : memorial.visibility === 'unlisted'
        ? t('made.details.visibilityUnlisted')
        : t('made.details.visibilityPrivate');
  const passedDate = memorial.passed
    ? longDate(memorial.passed, lang)
    : memorial.passedYear
      ? String(memorial.passedYear)
      : null;
  const createdDay = memorial.createdAt ? manilaDay(new Date(memorial.createdAt)) : made ? today : null;
  const createdValue = createdDay ? longDate(createdDay, lang) : years || petKind;

  const fallbackImg = card ? (
    <img className="made-stage-img" src={card.url} alt={t('made.cardAlt', { name })} width={1200} height={630} />
  ) : null;

  return (
    <section className="made-stage" aria-labelledby={headingId}>
      <div className="made-stage-frame">
        {canShow3d ? (
          <Suspense fallback={fallbackImg}>
            <ShareCardPreview
              name={name}
              line={cardLine}
              eyebrow={t('made.cardEyebrow')}
              host={window.location.host}
              subtitle={years}
              photoUrl={usablePhotoUrl}
              fallbackPortraitUrl={fallbackPortrait}
              lightsCount={memorial.counts.lights}
              quality={quality}
              reducedMotion={reducedMotion}
              ariaLabel={t('made.cardAlt', { name })}
              replayLabel={t('made.replayCard')}
              onFallback={() => setWebglFailed(true)}
            />
          </Suspense>
        ) : (
          fallbackImg
        )}
      </div>

      <div className="made-stage-controls">
        <div className="made-stage-head">
          <span className="made-stage-status">
            <GoldDot />
            <span>{visibilityLabel}</span>
          </span>
          <div className="made-stage-rail-right">
            {memorial.isOwner && (
              <div className="made-stage-owner-links">
                <Link className="made-stage-chip" to={withLang(`/family/${slug}`, lang)}>
                  {t('memorial.family')}
                </Link>
                <Link className="made-stage-chip accent" to={withLang(`/edit/${slug}`, lang)}>
                  <Icon name="edit" size={13} />
                  <span>{t('memorial.edit')}</span>
                </Link>
              </div>
            )}
            <button
              type="button"
              className="made-stage-close"
              onClick={onDone}
              aria-label={t('made.done')}
              title={t('made.done')}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>

        <div className="made-stage-copy">
          <h2 id={headingId} ref={heading} tabIndex={-1}>
            {made ? t('made.title', { name }) : t('made.cardTitle', { name })}
          </h2>
          <p>{t('made.body', { name })}</p>
        </div>

        <dl className="made-stage-details">
          <div className="made-stage-detail">
            <dt>{park ? t('made.details.lanternSpot') : t('made.details.visibility')}</dt>
            <dd>
              {park && memorial.lantern ? (
                <Link className="made-stage-detail-link" to={parkPath(memorial.lantern.place, lang, slug)} state={{ visit: true }}>
                  {park}
                </Link>
              ) : (
                visibilityLabel
              )}
            </dd>
          </div>
          <div className="made-stage-detail">
            <dt>{memorial.lantern ? t('made.details.grove') : t('made.details.memorialYears')}</dt>
            <dd>
              {memorial.lantern ? t('park.grove', { n: memorial.lantern.grove + 1 }) : years || t(`species.${memorial.species}`)}
            </dd>
          </div>
          <div className="made-stage-detail">
            <dt>{passedDate ? t(`memorial.deathWording.${memorial.deathWording}`) : t('make.save.kind')}</dt>
            <dd>{passedDate ?? petKind}</dd>
          </div>
          <div className="made-stage-detail">
            <dt>{createdDay ? t('made.details.createdOn') : t('made.details.visibility')}</dt>
            <dd>{createdDay ? createdValue : visibilityLabel}</dd>
          </div>
        </dl>

        <div className="made-stage-linkrow" aria-label={t('made.details.shareLink')}>
          <span className="made-stage-url" title={shareUrl}>
            {displayUrl}
          </span>
          <button type="button" className="made-stage-copybtn" onClick={() => void copyLink()}>
            <Icon name="link" size={14} />
            <span>{copied ? t('memorial.copied') : t('memorial.copyLink')}</span>
          </button>
        </div>

        {made?.photo === 'pending' && <p className="made-stage-note">{t('made.photoPending')}</p>}

        <div className={shareFiles ? 'made-stage-actions' : 'made-stage-actions single'}>
          {shareFiles && (
            <button
              type="button"
              className="btn btn-gold"
              disabled={busyPng || gifProgress !== null}
              onClick={() => void sharePicture()}
            >
              <Icon name="share" size={16} />
              {busyPng && !downloadOpen ? t('made.makingPng') : t('made.shareImage')}
            </button>
          )}
          <button
            type="button"
            className={shareFiles ? 'btn made-stage-ghost' : 'btn btn-gold'}
            disabled={busyPng || gifProgress !== null}
            onClick={openDownload}
          >
            <Icon name="download" size={16} />
            {t('made.downloadImage')}
          </button>
        </div>
      </div>

      <Dialog
        open={downloadOpen}
        onClose={() => {
          if (!busyPng && gifProgress === null) setDownloadOpen(false);
        }}
        labelledBy={downloadTitleId}
      >
        <div className="dialog-body">
          <h2 id={downloadTitleId}>{t('made.downloadTitle', { name })}</h2>
          <p className="muted">{t('made.downloadBody')}</p>

          <div className="download-choices">
            <button
              type="button"
              className="download-choice"
              disabled={busyPng || gifProgress !== null}
              onClick={() => void downloadPng()}
            >
              <span className="download-choice-badge">PNG</span>
              <span className="download-choice-copy">
                <span className="download-choice-title">
                  {busyPng ? t('made.makingPng') : t('made.downloadPngTitle')}
                </span>
                <span className="download-choice-desc">{t('made.downloadPngDesc')}</span>
              </span>
              <Icon name="download" size={17} />
            </button>

            {canExportGif && (
              <button
                type="button"
                className="download-choice accent"
                disabled={busyPng || gifProgress !== null}
                onClick={() => void downloadGif()}
              >
                <span className="download-choice-badge gold">GIF</span>
                <span className="download-choice-copy">
                  <span className="download-choice-title">
                    {gifProgress !== null ? t('made.makingGif', { pct: gifProgress }) : t('made.downloadGifTitle')}
                  </span>
                  <span className="download-choice-desc">{t('made.downloadGifDesc')}</span>
                </span>
                <Icon name="download" size={17} />
              </button>
            )}
          </div>

          <div className="dialog-actions">
            <button
              type="button"
              className="btn btn-outline"
              disabled={busyPng || gifProgress !== null}
              onClick={() => setDownloadOpen(false)}
            >
              {t('memorial.close')}
            </button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
