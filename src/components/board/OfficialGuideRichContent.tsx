'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { AppIcon } from '@/components/AppIcon';
import { trackGuideEvent } from '@/lib/guide/guideAnalytics';
import {
  buildGuideCorrectionBody,
  buildGuideCorrectionMailtoUrl,
  buildGuideCorrectionSubject,
  readGuideBookmarks,
  readGuideChecklistState,
  readGuideHelpfulState,
  toggleGuideBookmark,
  toggleGuideHelpfulState,
  writeGuideChecklistState,
} from '@/lib/guide/guideLocalState';
import type {
  BoardPostImage,
  PostGuideImageAsset,
  PostGuideRichContent,
  PostGuideSection,
} from '@/types/komanavi';
import styles from './OfficialGuideRichContent.module.css';

export interface RelatedGuideCardItem {
  id: string;
  title: string;
  categoryLabel?: string;
  readingTimeLabel?: string;
}

interface OfficialGuideRichContentProps {
  postId?: string;
  title: string;
  guideRich: PostGuideRichContent;
  relatedGuides?: RelatedGuideCardItem[];
  onSelectRelatedGuide?: (postId: string) => void;
  onOpenLightbox?: (images: BoardPostImage[], index: number) => void;
}

function renderHighlightedText(text: string, highlights?: string[]): React.ReactNode {
  const keywords = [...new Set(highlights?.map((item) => item.trim()))]
    .filter((item) => item.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (!keywords.length) return text;

  const pattern = new RegExp(`(${keywords.map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
  return text.split(pattern).map((part, index) => index % 2
    ? <mark key={index} className={styles.mark}>{part}</mark>
    : part
  );
}

function GuideImage({ asset, thumbnail = false, priority = false, onError }: {
  asset: PostGuideImageAsset;
  thumbnail?: boolean;
  priority?: boolean;
  onError: () => void;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={thumbnail ? asset.thumbUrl || asset.url : asset.url}
      alt={asset.alt}
      width={asset.width || 960}
      height={asset.height || 640}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      onError={onError}
    />
  );
}

export function OfficialGuideCardHero({ guideRich }: { guideRich: PostGuideRichContent }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const hero = guideRich.heroImage;
  if (!hero?.url) return null;

  return (
    <div
      data-official-guide-card-hero="true"
      className={styles.thumbnail}
    >
      {failedUrl === hero.url ? (
        <div
          data-official-guide-image-fallback="true"
          className={styles.imageFallback}
          role="img"
          aria-label={hero.alt || `${guideRich.universityShortName} ${guideRich.categoryLabel}`}
        >
          <AppIcon name="image" className={styles.fallbackIcon} />
          <span className={styles.fallbackUniversity}>{guideRich.universityShortName}</span>
          <span className={styles.fallbackCategory}>{guideRich.categoryLabel}</span>
        </div>
      ) : (
        <GuideImage asset={hero} thumbnail onError={() => setFailedUrl(hero.url)} />
      )}
    </div>
  );
}

function GuideFigure({ asset, priority, fallbackTitle, fallbackSubtitle, onOpen }: {
  asset: PostGuideImageAsset;
  priority?: boolean;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
  onOpen?: (url: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  if (!asset.url) return null;
  const isPortrait = asset.aspect === 'portrait' || (
    asset.aspect !== 'landscape' &&
    typeof asset.width === 'number' &&
    typeof asset.height === 'number' &&
    asset.height > asset.width
  );
  const photoClass = asset.fit === 'contain'
    ? `${styles.photo} ${styles.artifact}`
    : isPortrait
      ? `${styles.photo} ${styles.portrait}`
      : styles.photo;
  const image = <GuideImage asset={asset} priority={priority} onError={() => setFailed(true)} />;

  return (
    <figure className={styles.figure}>
      {failed ? (
        <div
          data-official-guide-image-fallback="true"
          className={`${photoClass} ${styles.imageFallback}`}
          role="img"
          aria-label={asset.alt}
        >
          <AppIcon name="image" className={styles.fallbackIcon} />
          <span className={styles.fallbackUniversity}>{fallbackTitle || 'コマナビ 公式ガイド'}</span>
          <span className={styles.fallbackCategory}>{fallbackSubtitle || asset.alt}</span>
        </div>
      ) : onOpen ? (
        <button
          type="button"
          className={photoClass}
          onClick={() => onOpen(asset.url)}
          aria-label={`${asset.alt}を拡大する`}
        >
          {image}
        </button>
      ) : <div className={photoClass}>{image}</div>}
      {(asset.author || asset.license || asset.credit) && (() => {
        const attributionLabel = asset.author && asset.license
          ? `${asset.author} · ${asset.license}`
          : asset.author || asset.license || asset.credit;
        return (
          <figcaption>
            {asset.sourceUrl
              ? <a href={asset.sourceUrl} target="_blank" rel="noopener noreferrer">{attributionLabel}</a>
              : attributionLabel}
          </figcaption>
        );
      })()}
    </figure>
  );
}

function GuideParagraphs({ paragraphs, highlights }: {
  paragraphs?: string[];
  highlights?: string[];
}) {
  return paragraphs?.map((paragraph, index) => (
    <p className={styles.paragraph} key={index}>{renderHighlightedText(paragraph, highlights)}</p>
  ));
}

function GuideBullets({ items }: { items: NonNullable<PostGuideSection['bullets']> }) {
  return (
    <ul className={styles.bullets}>
      {items.map((item) => (
        <li key={item.title}>
          <strong>{item.title}</strong>
          <p>{item.detail}</p>
        </li>
      ))}
    </ul>
  );
}

function GuideInteractiveChecklist({
  postId,
  sectionId,
  checklist,
}: {
  postId: string;
  sectionId: string;
  checklist: NonNullable<PostGuideSection['checklist']>;
}) {
  const [checkedMap, setCheckedMap] = useState<Record<number, boolean>>(() =>
    readGuideChecklistState(postId, sectionId)
  );
  const doneCount = checklist.items.reduce((acc, _item, idx) => acc + (checkedMap[idx] ? 1 : 0), 0);
  const totalCount = checklist.items.length;

  const handleToggle = (idx: number) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [idx]: !prev[idx] };
      if (!next[idx]) delete next[idx];
      writeGuideChecklistState(postId, sectionId, next);
      return next;
    });
  };

  return (
    <div className={styles.checklist} data-official-guide-checklist="true">
      <div className={styles.checklistHeader}>
        <h4>{checklist.title}</h4>
        <span className={styles.checklistProgress} data-guide-checklist-progress="true">
          {doneCount} / {totalCount} 完了
        </span>
      </div>
      <ul>
        {checklist.items.map((item, idx) => {
          const checked = Boolean(checkedMap[idx]);
          return (
            <li key={item}>
              <label className={styles.checklistLabel}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggle(idx)}
                  className={styles.checklistInput}
                />
                <span className={checked ? styles.checklistTextDone : undefined}>{item}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function OfficialGuideRichContent({
  postId,
  title,
  guideRich,
  relatedGuides,
  onSelectRelatedGuide,
  onOpenLightbox,
}: OfficialGuideRichContentProps) {
  const resolvedPostId = postId || `${guideRich.universityShortName}_${guideRich.categoryLabel}`;
  const guideId = useId();
  const hasFaqs = Boolean(guideRich.faqs?.length);
  const [activeSection, setActiveSection] = useState<string>();
  const [bookmarked, setBookmarked] = useState<boolean>(() => readGuideBookmarks().includes(resolvedPostId));
  const [helpfulState, setHelpfulState] = useState(() => readGuideHelpfulState(resolvedPostId));
  const [showCorrectionPanel, setShowCorrectionPanel] = useState(false);
  const [copiedCorrection, setCopiedCorrection] = useState(false);
  const tocDetailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    trackGuideEvent('guide_open', { category: guideRich.categoryLabel });
  }, [resolvedPostId, guideRich.categoryLabel]);

  const handleToggleBookmark = () => {
    const result = toggleGuideBookmark(resolvedPostId);
    setBookmarked(result.bookmarked);
  };

  const handleToggleHelpful = () => {
    const next = toggleGuideHelpfulState(resolvedPostId);
    setHelpfulState(next);
    trackGuideEvent('guide_helpful_toggle', {
      category: guideRich.categoryLabel,
      helpful: next.helpful,
    });
  };

  const correctionSubject = buildGuideCorrectionSubject(guideRich.universityName, title);
  const correctionBody = buildGuideCorrectionBody(guideRich.universityName, title);
  const correctionMailto = buildGuideCorrectionMailtoUrl(guideRich.universityName, title);

  const handleCopyCorrection = async () => {
    const text = `${correctionSubject}\n\n${correctionBody}`;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedCorrection(true);
        return;
      }
    } catch {
      // Fallback below when clipboard API is unavailable.
    }
    setCopiedCorrection(false);
  };
  const galleryAssets = new Map<string, PostGuideImageAsset>();
  for (const asset of [
    guideRich.heroImage,
    ...guideRich.sections.flatMap((section) => [section.photo, ...(section.subsections ?? []).map((sub) => sub.photo)]),
    guideRich.secondaryImage,
  ]) {
    if (asset?.url && !galleryAssets.has(asset.url)) galleryAssets.set(asset.url, asset);
  }

  const openAssetLightbox = onOpenLightbox ? (url: string) => {
    const index = [...galleryAssets.keys()].indexOf(url);
    if (index < 0) return;
    onOpenLightbox([...galleryAssets.values()].map((asset) => ({
      url: asset.url,
      thumbUrl: asset.thumbUrl || asset.url,
      width: asset.width || 960,
      height: asset.height || 640,
      mode: 'standard',
    })), index);
  } : undefined;

  const toc = [
    ...guideRich.sections.map((section) => ({
      id: section.id,
      title: section.heading,
      children: section.subsections,
    })),
    ...(hasFaqs ? [{ id: 'faq', title: 'よくある質問', children: undefined }] : []),
    ...(guideRich.closing ? [{ id: 'closing', title: guideRich.closing.heading, children: undefined }] : []),
  ];
  const sectionId = (id: string) => `${guideId}-${id}`;
  const jumpTo = (id: string) => {
    const target = document.getElementById(sectionId(id));
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  };
  return (
    <div data-official-guide-rich="true" className={styles.guide}>
      <header className={styles.lead}>
        <div className={styles.leadMetaRow}>
          <div className={styles.meta}>
            {guideRich.categoryLabel}
          </div>
          <button
            type="button"
            data-guide-bookmark="true"
            aria-pressed={bookmarked}
            onClick={handleToggleBookmark}
            className={`${styles.bookmarkBtn} ${bookmarked ? styles.bookmarkBtnActive : ''}`}
          >
            <AppIcon name="bookmark" className={styles.icon} />
            <span>{bookmarked ? '保存済み' : 'あとで読む'}</span>
          </button>
        </div>
        <h2 className={styles.title}>{title}</h2>
      </header>
      {guideRich.heroImage && (
        <GuideFigure
          key={guideRich.heroImage.url}
          asset={guideRich.heroImage}
          fallbackTitle={guideRich.universityName}
          fallbackSubtitle={guideRich.categoryLabel}
          onOpen={openAssetLightbox}
          priority
        />
      )}
      <p className={styles.deck}>{guideRich.subtitle}</p>
      {guideRich.speechPair?.map((speech, index) => (
        <p className={styles.paragraph} key={index}><strong>{speech.speaker}　</strong>{speech.text}</p>
      ))}
      <GuideParagraphs paragraphs={guideRich.leadParagraphs} />

      {guideRich.pointBox && (
        <div className={styles.keyPoints}>
          <h3>{guideRich.pointBox.title}</h3>
          <ul>
            {guideRich.pointBox.items.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      )}

      {toc.length >= 2 && (
        <nav aria-label="記事の目次" data-official-guide-toc="true" className={styles.toc}>
          <details ref={tocDetailsRef}>
            <summary id={sectionId('toc')}>
              <AppIcon name="book" className={styles.icon} />
              目次
              <AppIcon name="chevronDown" className={styles.icon} />
            </summary>
            <ol>
              {toc.map((entry, index) => (
                <li key={entry.id}>
                  <div className={styles.tocRow}>
                    <button type="button" onClick={() => jumpTo(entry.id)}>
                      <span aria-hidden="true" className={styles.tocNumber}>{String(index + 1).padStart(2, '0')}</span>
                      <span>{entry.title}</span>
                    </button>
                    {!!entry.children?.length && (
                      <button
                        type="button"
                        className={styles.tocToggle}
                        aria-label={`${entry.title}の小見出し`}
                        aria-expanded={activeSection === entry.id}
                        aria-controls={sectionId(`toc-${entry.id}`)}
                        onClick={() => setActiveSection(activeSection === entry.id ? undefined : entry.id)}
                      >
                        <AppIcon name="chevronDown" className={styles.icon} />
                      </button>
                    )}
                  </div>
                  {!!entry.children?.length && (
                    <ul hidden={activeSection !== entry.id} id={sectionId(`toc-${entry.id}`)} className={styles.tocChildren}>
                      {entry.children.map((child) => (
                        <li key={child.id}>
                          <button type="button" onClick={() => jumpTo(`${entry.id}-${child.id}`)}>{child.heading}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </details>
        </nav>
      )}

      {guideRich.sections.map((section) => (
        <section className={styles.section} key={section.id} aria-labelledby={sectionId(section.id)}>
          <h3 id={sectionId(section.id)} tabIndex={-1} className={styles.heading}>{section.heading}</h3>
          <GuideParagraphs paragraphs={section.paragraphs} highlights={section.highlights} />

          {section.photo && (
            <GuideFigure
              key={section.photo.url}
              asset={section.photo}
              fallbackTitle={guideRich.universityShortName}
              fallbackSubtitle={section.heading}
              onOpen={openAssetLightbox}
            />
          )}
          {!!section.summaryTable?.length && (
            <dl className={styles.facts}>
              {section.summaryTable.map((row) => (
                <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>
              ))}
            </dl>
          )}
          {!!section.chips?.length && (
            <ul className={styles.chips} aria-label="学部・学域">
              {section.chips.map((chip) => <li key={chip}>{chip}</li>)}
            </ul>
          )}
          {!!section.subsections?.length && (
            <div className={styles.subsections}>
              {section.subsections.map((sub) => (
                <div key={sub.id} className={styles.subsection}>
                  <h4 id={sectionId(`${section.id}-${sub.id}`)} tabIndex={-1}>{sub.heading}</h4>
                  <GuideParagraphs paragraphs={sub.paragraphs} highlights={sub.highlights} />
                  {sub.photo && (
                    <GuideFigure
                      key={sub.photo.url}
                      asset={sub.photo}
                      fallbackTitle={guideRich.universityShortName}
                      fallbackSubtitle={sub.heading}
                      onOpen={openAssetLightbox}
                    />
                  )}
                  {!!sub.bullets?.length && <GuideBullets items={sub.bullets} />}
                </div>
              ))}
            </div>
          )}
          {!!section.bullets?.length && <GuideBullets items={section.bullets} />}
          {!!section.timelineSteps?.length && (
            <ol className={styles.steps}>
              {section.timelineSteps.map((step) => (
                <li key={step.step}>
                  <span className={styles.stepNumber} aria-hidden="true">{step.step}</span>
                  <div><h4>{step.title}</h4><p>{step.detail}</p></div>
                </li>
              ))}
            </ol>
          )}
          {section.checklist && (
            <GuideInteractiveChecklist
              key={`${resolvedPostId}:${section.id}`}
              postId={resolvedPostId}
              sectionId={section.id}
              checklist={section.checklist}
            />
          )}
          {section.callout && (
            <aside className={styles.callout} data-tone={section.callout.tone}>
              <h4>{section.callout.title}</h4>
              <p>{section.callout.body}</p>
            </aside>
          )}
          {!!section.links?.length && (
            <ul className={styles.links}>
              {section.links.filter((link) => /^https?:\/\//i.test(link.url)).map((link) => (
                <li key={`${link.url}-${link.label}`}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer">
                    <div>
                      {link.badge && <small>{link.badge}</small>}
                      <strong>{link.label}</strong>
                      {link.description && <p>{link.description}</p>}
                    </div>
                    <AppIcon name="externalLink" className={styles.icon} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      {guideRich.secondaryImage && (
        <GuideFigure
          key={guideRich.secondaryImage.url}
          asset={guideRich.secondaryImage}
          fallbackTitle={guideRich.universityName}
          fallbackSubtitle={guideRich.categoryLabel}
          onOpen={openAssetLightbox}
        />
      )}
      {hasFaqs && (
        <section className={styles.section} data-official-guide-faq="true" aria-labelledby={sectionId('faq')}>
          <h3 id={sectionId('faq')} tabIndex={-1} className={styles.heading}>よくある質問</h3>
          <div className={styles.faq}>
            {guideRich.faqs?.map(({ q, a }) => (
              <details key={q}>
                <summary className="focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--kn-brand)]">
                  <span>{q}</span><AppIcon name="chevronDown" className={styles.icon} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      )}
      {guideRich.closing && (
        <section className={styles.section} aria-labelledby={sectionId('closing')}>
          <h3 id={sectionId('closing')} tabIndex={-1} className={styles.heading}>{guideRich.closing.heading}</h3>
          <GuideParagraphs paragraphs={guideRich.closing.paragraphs} />
        </section>
      )}
      <section className={styles.feedbackCard} data-official-guide-feedback="true" aria-label="ガイドのフィードバック">
        <div className={styles.feedbackActions}>
          <button
            type="button"
            data-guide-helpful="true"
            aria-pressed={helpfulState.helpful}
            onClick={handleToggleHelpful}
            className={`${styles.feedbackBtn} ${helpfulState.helpful ? styles.feedbackBtnActive : ''}`}
          >
            <AppIcon name="check" className={styles.icon} />
            <span>役に立った{helpfulState.count > 0 ? ` (${helpfulState.count})` : ''}</span>
          </button>
          <button
            type="button"
            data-guide-report-outdated="true"
            aria-expanded={showCorrectionPanel}
            onClick={() => {
              setCopiedCorrection(false);
              setShowCorrectionPanel((prev) => !prev);
            }}
            className={styles.feedbackBtn}
          >
            <AppIcon name="edit" className={styles.icon} />
            <span>情報が古い・修正を提案</span>
          </button>
        </div>
        {helpfulState.helpful && (
          <p className={styles.feedbackNote}>ありがとうございます（この端末に保存されました）</p>
        )}
        {showCorrectionPanel && (
          <div className={styles.correctionPanel}>
            <p className={styles.correctionSubject}>{correctionSubject}</p>
            <div className={styles.correctionActions}>
              <a href={correctionMailto} className={styles.correctionLink}>
                <AppIcon name="mail" className={styles.icon} />
                <span>メールで送る</span>
              </a>
              <button type="button" onClick={handleCopyCorrection} className={styles.correctionCopyBtn}>
                <AppIcon name="copy" className={styles.icon} />
                <span>{copiedCorrection ? 'コピーしました' : '内容をコピー'}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {!!relatedGuides?.length && (
        <section className={styles.relatedSection} data-official-guide-related="true" aria-label="関連ガイド">
          <h3 className={styles.relatedHeading}>あわせて読む</h3>
          <div className={styles.relatedGrid}>
            {relatedGuides.slice(0, 2).map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.relatedCard}
                onClick={() => onSelectRelatedGuide?.(item.id)}
              >
                <div className={styles.relatedMeta}>
                  {[item.categoryLabel, item.readingTimeLabel].filter(Boolean).join(' ・ ')}
                </div>
                <div className={styles.relatedTitleRow}>
                  <strong>{item.title}</strong>
                  <AppIcon name="chevronRight" className={styles.icon} />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {toc.length >= 2 && (
        <button className={styles.backToToc} type="button" onClick={() => {
          if (tocDetailsRef.current) tocDetailsRef.current.open = true;
          jumpTo('toc');
        }}>
          <AppIcon name="chevronDown" className={styles.icon} />目次に戻る
        </button>
      )}
    </div>
  );
}

