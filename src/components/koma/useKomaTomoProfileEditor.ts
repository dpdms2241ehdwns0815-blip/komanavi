import React, { useEffect, useState } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { KOMA_QA_PROMPTS, KONOMI_CARD_CATALOG } from '@/data/constants';
import { prepareEditedImageDataUrl } from '@/lib/media/mediaProcessing';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { logSafeError } from '@/lib/safeLogger';
import { isDuplicateKomaPhoto } from '@/lib/komaPhotoDedup';
import { readCachedJson, writeCachedJson } from '@/lib/localJsonCache';
import { KOMA_QA_LEGACY_KEY, getScopedKomaQaStorageKey } from '@/components/koma/komaShared';
import { useImageUploadPreview } from '@/hooks/useImageUploadPreview';
import { parseFocusAreaList, type KomaWizardStepNum } from '@/components/koma/KomaOnboardingWizard';
import {
  createVoiceIntroRecorder,
  VOICE_INTRO_LIMIT_SECONDS,
  type VoiceIntroError,
  type VoiceIntroState,
} from '@/lib/media/voiceIntroRecorder';
import type { KomaPhotoItem, KomaPurposeBadge, KomaSpecs } from '@/types/komanavi';
import type { KomaTomoChapterProps } from '../KomaTomoChapter';

type ProfileEditorProps = Pick<
  KomaTomoChapterProps,
  | 'userId'
  | 'myName'
  | 'myFaculty'
  | 'myYear'
  | 'myPhotos'
  | 'mySpecs'
  | 'myKonomiCards'
  | 'myPurposeBadge'
  | 'myShowFaculty'
  | 'myShowGrade'
  | 'myQaAnswers'
  | 'myPrivateCustomCards'
  | 'onToast'
  | 'onCreatePrivateKonomiCard'
  | 'onUpdateMyKomaProfile'
>;
const VOICE_INTRO_ERRORS: Record<VoiceIntroError, string> = {
  unsupported: 'この端末では音声を録音できません',
  microphone: 'マイクを使えません。設定からマイクの許可をオンにしてください',
  recording: '録音できませんでした。もう一度試してください',
  empty: '音声が入っていませんでした。もう一度試してください',
};


const OFFICIAL_CARD_SET = new Set<string>(KONOMI_CARD_CATALOG);
const VOICE_BUCKET = 'koma-voice-intros';
const VOICE_OBJECT = 'profile-intro';
type VoiceIntro = { url: string; duration: number };

export function useKomaTomoProfileEditor(props: ProfileEditorProps, komaTourActive: boolean) {
  const [gatePhotos, setGatePhotos] = useState<KomaPhotoItem[]>(() => props.myPhotos.filter((p) => Boolean(p.customUrl)));
  const [myEditOpen, setMyEditOpen] = useState(false);
  const [showAllFocusAreas, setShowAllFocusAreas] = useState(false);

  const hasInitialGatePhotos = props.myPhotos.length >= 1;
  const birthplaceCustomizedRef = React.useRef(false);
  const [draftSpecs, setDraftSpecs] = useState<KomaSpecs>(() =>
    hasInitialGatePhotos
      ? {
          ...props.mySpecs,
          age: props.mySpecs.age || '20歳',
          birthplace: props.mySpecs.birthplace || '',
        }
      : {
          age: '',
          birthplace: '',
          mbti: '',
          holiday: '',
          meetPref: '',
          bio: '',
        }
  );
  const [draftKonomi, setDraftKonomi] = useState<string[]>(() =>
    hasInitialGatePhotos ? props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)) : []
  );
  const [draftPhotos, setDraftPhotos] = useState<KomaPhotoItem[]>(props.myPhotos);
  const [draftPurpose, setDraftPurpose] = useState<KomaPurposeBadge | ''>(() =>
    hasInitialGatePhotos ? props.myPurposeBadge : ''
  );
  const [draftShowFaculty, setDraftShowFaculty] = useState(props.myShowFaculty);
  const [draftShowGrade, setDraftShowGrade] = useState(props.myShowGrade);
  const [draftNickname, setDraftNickname] = useState(props.myName ?? '');
  const [newPrivateCardDraft, setNewPrivateCardDraft] = useState('');
  const qaStorageKey = getScopedKomaQaStorageKey(props.userId);
  const [draftQa, setDraftQa] = useState<{ q: string; a: string }[]>(() => {
    const defaults = KOMA_QA_PROMPTS.map((q) => ({ q, a: '' }));
    const remoteQa = props.myQaAnswers;
    if (Array.isArray(remoteQa) && remoteQa.some((item) => item.a?.trim())) {
      return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: remoteQa[idx]?.a ?? '' }));
    }
    const parsed =
      readCachedJson<{ q: string; a: string }[] | null>(qaStorageKey, null) ??
      readCachedJson<{ q: string; a: string }[] | null>(KOMA_QA_LEGACY_KEY, null);
    if (!Array.isArray(parsed)) return defaults;
    return KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: parsed[idx]?.a ?? '' }));
  });
  const [wizardStep, setWizardStep] = useState<KomaWizardStepNum>(1);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [prefRegion, setPrefRegion] = useState<string>('');
  useEffect(() => {
    if (myEditOpen || komaTourActive) return;
    if (props.myPhotos.length >= 1) {
      setGatePhotos(props.myPhotos.filter((p) => Boolean(p.customUrl)));
      setDraftPhotos(props.myPhotos);
      setDraftSpecs({
        ...props.mySpecs,
        age: props.mySpecs.age || '20歳',
        birthplace: props.mySpecs.birthplace || '',
      });
      setDraftKonomi(props.myKonomiCards.filter((c) => OFFICIAL_CARD_SET.has(c)));
      setDraftPurpose(props.myPurposeBadge);
      setDraftShowFaculty(props.myShowFaculty);
      setDraftShowGrade(props.myShowGrade);
    }
    setDraftNickname(props.myName ?? '');
    if (Array.isArray(props.myQaAnswers) && props.myQaAnswers.some((item) => item.a?.trim())) {
      setDraftQa(KOMA_QA_PROMPTS.map((q, idx) => ({ q, a: props.myQaAnswers?.[idx]?.a ?? '' })));
    }
  }, [
    myEditOpen,
    komaTourActive,
    props.myPhotos,
    props.mySpecs,
    props.myKonomiCards,
    props.myPurposeBadge,
    props.myShowFaculty,
    props.myShowGrade,
    props.myQaAnswers,
    props.myName,
  ]);
  const [savedVoiceIntro, setSavedVoiceIntro] = useState<VoiceIntro | null>(null);
  const [draftVoiceIntro, setDraftVoiceIntro] = useState<(VoiceIntro & { blob: Blob }) | null>();
  const voiceIntro = myEditOpen && draftVoiceIntro !== undefined ? draftVoiceIntro : savedVoiceIntro;
  const [voiceSaving, setVoiceSaving] = useState(false);
  const voiceSavingRef = React.useRef(false);
  const voiceRevisionRef = React.useRef(0);
  const currentUserRef = React.useRef(props.userId);
  currentUserRef.current = props.userId;
  const [voiceCapture, setVoiceCapture] = useState<VoiceIntroState>({ phase: 'idle', elapsedSeconds: 0 });
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [playingVoiceProfId, setPlayingVoiceProfId] = useState<string | null>(null);
  const voicePlayerRef = React.useRef<{ profileId: string; audio: HTMLAudioElement } | null>(null);
  const [voiceRecorder] = useState(() => createVoiceIntroRecorder({
    onState: setVoiceCapture,
    onClip: (blob, duration) => setDraftVoiceIntro({ blob, url: URL.createObjectURL(blob), duration }),
    onError: (error) => setVoiceError(VOICE_INTRO_ERRORS[error]),
  }));
  const savedVoiceUrl = savedVoiceIntro?.url;
  const draftVoiceUrl = draftVoiceIntro?.url;

  const stopVoicePlayback = React.useCallback((notify = true) => {
    const player = voicePlayerRef.current;
    voicePlayerRef.current = null;
    player?.audio.pause();
    if (notify) setPlayingVoiceProfId(null);
  }, []);

  useEffect(() => {
    if (savedVoiceUrl) return () => URL.revokeObjectURL(savedVoiceUrl);
  }, [savedVoiceUrl]);

  useEffect(() => {
    if (draftVoiceUrl) return () => URL.revokeObjectURL(draftVoiceUrl);
  }, [draftVoiceUrl]);

  useEffect(() => {
    setSavedVoiceIntro(null);
    setDraftVoiceIntro(undefined);
    setVoiceError(null);
    setVoiceCapture({ phase: 'idle', elapsedSeconds: 0 });
    setPlayingVoiceProfId(null);
    const releaseVoice = () => {
      voiceRecorder.cancel();
      stopVoicePlayback();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) releaseVoice();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', releaseVoice);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', releaseVoice);
      voiceRecorder.cancel(false);
      stopVoicePlayback(false);
    };
  }, [props.userId, voiceRecorder, stopVoicePlayback]);

  useEffect(() => {
    const userId = props.userId;
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures || !supabase || !userId) return;
    const bucket = supabase.storage.from(VOICE_BUCKET);
    const key = `${userId}/${VOICE_OBJECT}`;
    const revision = voiceRevisionRef.current;
    let cancelled = false;
    void (async () => {
      const { data: info, error } = await bucket.info(key);
      if (error || !info) return;
      const { data: blob, error: downloadError } = await bucket.download(key);
      if (cancelled || voiceRevisionRef.current !== revision || downloadError || !blob?.size) return;
      const duration = Number(info.metadata?.duration);
      setSavedVoiceIntro({
        url: URL.createObjectURL(blob),
        duration: Number.isFinite(duration) && duration > 0 ? Math.min(duration, VOICE_INTRO_LIMIT_SECONDS) : 0,
      });
    })().catch((error) => logSafeError('voice_intro_load_failed', error));
    return () => { cancelled = true; };
  }, [props.userId]);

  const saveVoiceIntro = async () => {
    if (draftVoiceIntro === undefined) return true;
    if (voiceSavingRef.current) return false;
    const userId = props.userId;
    if (!supabase || !userId) {
      setVoiceError('接続を確認して、もう一度保存してください。');
      return false;
    }
    voiceSavingRef.current = true;
    setVoiceSaving(true);
    setVoiceError(null);
    const bucket = supabase.storage.from(VOICE_BUCKET);
    const key = `${userId}/${VOICE_OBJECT}`;
    try {
      const contentType = draftVoiceIntro?.blob.type.split(';')[0].trim() || 'audio/webm';
      const result = draftVoiceIntro
        ? await bucket.upload(key, new Blob([draftVoiceIntro.blob], { type: contentType }), {
            upsert: true,
            cacheControl: '0',
            contentType,
            metadata: { duration: draftVoiceIntro.duration },
          })
        : await bucket.remove([key]);
      if (currentUserRef.current !== userId) return false;
      if (result.error) throw result.error;
      voiceRevisionRef.current += 1;
      setSavedVoiceIntro(draftVoiceIntro ? {
        url: URL.createObjectURL(draftVoiceIntro.blob),
        duration: draftVoiceIntro.duration,
      } : null);
      return true;
    } catch (error) {
      logSafeError('voice_intro_save_failed', error);
      if (currentUserRef.current === userId) setVoiceError('音声を保存できませんでした。もう一度試してください。');
      return false;
    } finally {
      voiceSavingRef.current = false;
      setVoiceSaving(false);
    }
  };

  const closeMyEdit = () => {
    if (voiceSavingRef.current) return;
    voiceRecorder.cancel();
    if (voicePlayerRef.current?.profileId === 'self') stopVoicePlayback();
    setVoiceError(null);
    setDraftVoiceIntro(undefined);
    setMyEditOpen(false);
  };

  const toggleKomaVoiceRecord = () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures || voiceSavingRef.current) return;
    if (voiceCapture.phase === 'requesting') voiceRecorder.cancel();
    else if (voiceCapture.phase === 'recording') voiceRecorder.stop();
    else if (voiceCapture.phase === 'idle') {
      stopVoicePlayback();
      setVoiceError(null);
      void voiceRecorder.start();
    }
  };

  const toggleProfileVoicePlay = (profId: string, url?: string) => {
    const wasPlaying = voicePlayerRef.current?.profileId === profId;
    stopVoicePlayback();
    if (wasPlaying || !url || !/^(?:https?:\/\/|blob:)/i.test(url)) return;
    const audio = new Audio(url);
    const player = { profileId: profId, audio };
    voicePlayerRef.current = player;
    setPlayingVoiceProfId(profId);
    if (profId === 'self') setVoiceError(null);
    const handlePlaybackError = () => {
      if (voicePlayerRef.current !== player) return;
      stopVoicePlayback();
      if (profId === 'self') setVoiceError('録音を再生できませんでした。');
    };
    audio.onended = () => {
      if (voicePlayerRef.current === player) stopVoicePlayback();
    };
    audio.onerror = handlePlaybackError;
    void audio.play().catch(handlePlaybackError);
  };

  const recordButtonLabel = {
    idle: voiceIntro ? '録り直す' : '録音する',
    requesting: 'キャンセル',
    recording: `停止 (${voiceCapture.elapsedSeconds}s/${VOICE_INTRO_LIMIT_SECONDS}s)`,
    stopping: '処理中…',
  }[voiceCapture.phase];

  return {
    myEditOpen, setMyEditOpen,
    showAllFocusAreas, setShowAllFocusAreas,
    birthplaceCustomizedRef,
    qaStorageKey,
    gatePhotos, setGatePhotos,
    draftSpecs, setDraftSpecs,
    draftKonomi, setDraftKonomi,
    draftPhotos, setDraftPhotos,
    draftPurpose, setDraftPurpose,
    draftShowFaculty, setDraftShowFaculty,
    draftShowGrade, setDraftShowGrade,
    draftNickname, setDraftNickname,
    newPrivateCardDraft, setNewPrivateCardDraft,
    draftQa, setDraftQa,
    wizardStep, setWizardStep,
    wizardError, setWizardError,
    prefRegion, setPrefRegion,
    voiceIntro, clearVoiceIntro: () => setDraftVoiceIntro(null), saveVoiceIntro, voiceSaving,
    voiceCapture, setVoiceCapture,
    voiceError, setVoiceError,
    playingVoiceProfId,
    stopVoicePlayback,
    closeMyEdit,
    toggleKomaVoiceRecord,
    toggleProfileVoicePlay,
    recordButtonLabel,
  };
}

export function useKomaTomoProfileEditorActions(
  props: ProfileEditorProps,
  editor: ReturnType<typeof useKomaTomoProfileEditor>,
  onPhotoGateComplete: () => void,
) {
  const {
    gatePhotos,
    setGatePhotos,
    draftSpecs,
    setDraftSpecs,
    draftKonomi,
    draftPhotos,
    setDraftPhotos,
    draftPurpose,
    draftShowFaculty,
    draftShowGrade,
    draftNickname,
    newPrivateCardDraft,
    setNewPrivateCardDraft,
    draftQa,
    setDraftQa,
    qaStorageKey,
    setWizardStep,
    setWizardError,
    closeMyEdit,
    saveVoiceIntro,
  } = editor;
  const {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
  } = useImageUploadPreview((msg) => {
    setWizardError(msg);
    props.onToast?.(msg);
  });

  const [uploadingPhotoCount, setUploadingPhotoCount] = useState(0);

  const handleUploadKomaPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const remainingSlots = Math.max(0, 3 - draftPhotos.length - uploadingPhotoCount);
    const files = Array.from(e.target.files ?? []).filter((f) => f.size > 0).slice(0, remainingSlots);
    e.target.value = '';
    if (files.length === 0) {
      if (remainingSlots <= 0) {
        props.onToast?.('写真は最大3枚まで登録できます');
      }
      return;
    }
    void openImagePreview(
      files,
      async (editedFiles) => {
        if (editedFiles.length === 0) return;
        const knownUrls: Array<string | undefined | null> = draftPhotos.map((p) => p.customUrl);
        let addedCount = 0;
        let blockedDuplicate = false;
        let failedCount = 0;

        setUploadingPhotoCount((prev) => prev + editedFiles.length);
        try {
          for (const targetFile of editedFiles) {
            try {
              const dataUrl = await prepareEditedImageDataUrl(targetFile, {
                purpose: 'board',
                maxDirectBytes: 450_000,
                fallback: () => compressImageFileToDataUrl(targetFile, 1280),
              });
              if (!dataUrl) {
                failedCount += 1;
                continue;
              }
              const isDup = await isDuplicateKomaPhoto(dataUrl, knownUrls);
              if (isDup) {
                blockedDuplicate = true;
                continue;
              }
              knownUrls.push(dataUrl);
              addedCount += 1;
              const newItem: KomaPhotoItem = {
                scene: 'campus_coffee',
                caption: '',
                customUrl: dataUrl,
              };
              setDraftPhotos((prev) =>
                [...prev.filter((item) => Boolean(item.customUrl)), newItem].slice(0, 3)
              );
            } finally {
              setUploadingPhotoCount((prev) => Math.max(0, prev - 1));
            }
          }
        } finally {
          setUploadingPhotoCount((prev) => Math.max(0, prev));
        }

        if (blockedDuplicate) {
          props.onToast?.('同じ写真は登録できません');
        } else if (failedCount > 0 && addedCount === 0) {
          props.onToast?.('画像を読み込めませんでした。別の写真をお試しください');
        }
      },
      {
        title: '写真の調整',
        defaultAspect: '4:5',
        allowAspectPresets: ['4:5', '1:1', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const handleCreatePrivateCard = () => {
    const clean = newPrivateCardDraft.trim().replace(/^#/, '');
    if (clean.length < 2) {
      props.onToast?.('2文字以上で入力してください');
      return;
    }
    props.onCreatePrivateKonomiCard(clean);
    setNewPrivateCardDraft('');
  };

  const handleGatePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 3 - gatePhotos.length));
    e.target.value = '';
    if (files.length === 0) return Promise.resolve();
    setWizardError(null);
    return openImagePreview(
      files,
      async (editedFiles) => {
        const knownUrls: Array<string | undefined | null> = gatePhotos.map((p) => p.customUrl);
        const knownFileSigs = new Set<string>();
        const added: KomaPhotoItem[] = [];
        let blockedDuplicate = false;
        let failedCount = 0;

        for (const file of editedFiles) {
          const fileSig = `${file.name}:${file.size}:${file.lastModified}`;
          if (knownFileSigs.has(fileSig)) {
            blockedDuplicate = true;
            continue;
          }
          const dataUrl = await prepareEditedImageDataUrl(file, {
            purpose: 'board',
            maxDirectBytes: 450_000,
            fallback: () => compressImageFileToDataUrl(file, 1280),
          });
          if (!dataUrl) {
            failedCount += 1;
            continue;
          }
          const isDup = await isDuplicateKomaPhoto(dataUrl, knownUrls);
          if (isDup) {
            blockedDuplicate = true;
            continue;
          }
          knownFileSigs.add(fileSig);
          knownUrls.push(dataUrl);
          added.push({ scene: 'campus_coffee', caption: '', customUrl: dataUrl });
        }

        if (added.length > 0) {
          setGatePhotos((prev) => {
            const existingSet = new Set(prev.map((p) => p.customUrl).filter(Boolean));
            const fresh = added.filter((item) => !item.customUrl || !existingSet.has(item.customUrl));
            return [...prev, ...fresh].slice(0, 3);
          });
        }
        if (blockedDuplicate) {
          const msg = '同じ写真は登録できません';
          setWizardError(msg);
          props.onToast?.(msg);
        } else if (failedCount > 0 && added.length === 0) {
          const msg = '画像を読み込めませんでした。別の写真をお試しください';
          setWizardError(msg);
          props.onToast?.(msg);
        }
      },
      {
        title: '写真の調整',
        defaultAspect: '4:5',
        allowAspectPresets: ['4:5', '1:1', 'original'],
        defaultMaxSide: 1280,
      }
    );
  };

  const saveQaToSupabase = async (qaItems: { q: string; a: string }[]) => {
    if (!isSupabaseConfigured || !supabase || !props.userId) return;
    try {
      await supabase.rpc('save_koma_profile_extras_v10', {
        p_qa: qaItems.slice(0, 5),
        p_stealth_asiato: true,
      });
    } catch {
      // ignore offline
    }
  };

  const handleCompletePhotoGate = () => {
    setWizardError(null);
    const uploaded = gatePhotos
      .filter((p) => Boolean(p.customUrl) && !p.customUrl?.startsWith('/assets/doodles/doodle_'))
      .map((p) => ({ ...p, caption: (p.caption ?? '').trim().slice(0, 20) }));

    if (uploaded.length < 1) {
      setWizardStep(1);
      setWizardError('写真を1枚以上登録してください');
      return;
    }

    if (!draftPurpose || !draftSpecs.age) {
      setWizardStep(2);
      setWizardError('主な利用目的・年齢（18〜29歳）を選択してください');
      return;
    }
    if (draftSpecs.meetPref.trim().length < 2) {
      setWizardStep(3);
      setWizardError('大学生活スタイルを選択または2文字以上で入力してください');
      return;
    }
    if (!draftSpecs.birthplace) {
      setWizardStep(4);
      setWizardError('出身地を選択してください');
      return;
    }
    const focusList = parseFocusAreaList(draftSpecs.holiday);
    if (focusList.length < 2) {
      setWizardStep(5);
      setWizardError('興味のあるテーマを2つ以上選んでください');
      return;
    }

    const resolvedBio = draftSpecs.bio.trim();

    const cleanQa = draftQa.slice(0, 5);
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);

    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: {
        ...draftSpecs,
        bio: resolvedBio,
        mbti: draftSpecs.mbti || '未設定',
      },
      photos: uploaded,
      purposeBadge: draftPurpose,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
      qa: cleanQa,
    });
    onPhotoGateComplete();
  };

  const handleSaveMyCard = async () => {
    const validPhotos = draftPhotos.filter((p) => Boolean(p.customUrl)).slice(0, 3).map((p) => ({
      ...p,
      caption: (p.caption ?? '').trim().slice(0, 20),
    }));
    const finalPhotos: KomaPhotoItem[] =
      validPhotos.length > 0 ? validPhotos : [{ scene: 'campus_coffee', caption: 'キャンパスアバター' }];
    const cleanQa = draftQa.slice(0, 5);
    if (!(await saveVoiceIntro())) return;
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);
    props.onUpdateMyKomaProfile({
      konomiCards: draftKonomi.filter((c) => OFFICIAL_CARD_SET.has(c)),
      specs: draftSpecs,
      photos: finalPhotos,
      purposeBadge: (draftPurpose || props.myPurposeBadge) as KomaPurposeBadge,
      showFaculty: draftShowFaculty,
      showGrade: draftShowGrade,
      qa: cleanQa,
    });
    closeMyEdit();
  };

  return {
    imagePreviewTask,
    openImagePreview,
    closeImagePreview,
    confirmImagePreview,
    uploadingPhotoCount,
    handleUploadKomaPhoto,
    handleCreatePrivateCard,
    handleGatePhotoUpload,
    handleCompletePhotoGate,
    handleSaveMyCard,
  };
}
