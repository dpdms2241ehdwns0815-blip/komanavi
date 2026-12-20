import React, { useEffect, useState } from 'react';
import { FIRST_RELEASE_FEATURE_FLAGS } from '@/config/appMode';
import { KOMA_QA_PROMPTS, KONOMI_CARD_CATALOG } from '@/data/constants';
import { compressImageFileToDataUrl } from '@/lib/timetableParser';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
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
  const [voiceIntro, setVoiceIntro] = useState<{ url: string; duration: number } | null>(null);
  const [voiceCapture, setVoiceCapture] = useState<VoiceIntroState>({ phase: 'idle', elapsedSeconds: 0 });
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [playingVoiceProfId, setPlayingVoiceProfId] = useState<string | null>(null);
  const voicePlayerRef = React.useRef<{ profileId: string; audio: HTMLAudioElement } | null>(null);
  const [voiceRecorder] = useState(() => createVoiceIntroRecorder({
    onState: setVoiceCapture,
    onClip: (blob, duration) => setVoiceIntro({ url: URL.createObjectURL(blob), duration }),
    onError: (error) => setVoiceError(VOICE_INTRO_ERRORS[error]),
  }));
  const voiceIntroUrl = voiceIntro?.url;

  const stopVoicePlayback = React.useCallback((notify = true) => {
    const player = voicePlayerRef.current;
    voicePlayerRef.current = null;
    player?.audio.pause();
    if (notify) setPlayingVoiceProfId(null);
  }, []);

  useEffect(() => {
    if (voiceIntroUrl) return () => URL.revokeObjectURL(voiceIntroUrl);
  }, [voiceIntroUrl]);

  useEffect(() => {
    setVoiceIntro(null);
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

  const closeMyEdit = () => {
    voiceRecorder.cancel();
    if (voicePlayerRef.current?.profileId === 'self') stopVoicePlayback();
    setVoiceError(null);
    setMyEditOpen(false);
  };

  const toggleKomaVoiceRecord = () => {
    if (!FIRST_RELEASE_FEATURE_FLAGS.enableVoiceFeatures) return;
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
    voiceIntro, setVoiceIntro,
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

  const handleUploadKomaPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void openImagePreview(
      file,
      async (edited) => {
        const targetFile = edited[0] ?? file;
        const dataUrl = await compressImageFileToDataUrl(targetFile, 1280);
        if (!dataUrl) {
          props.onToast?.('画像を読み込めませんでした。別の写真をお試しください');
          return;
        }
        const isDup = await isDuplicateKomaPhoto(
          dataUrl,
          draftPhotos.map((p) => p.customUrl)
        );
        if (isDup) {
          props.onToast?.('同じ写真は登録できません');
          return;
        }
        setDraftPhotos((prev) => [
          ...prev.slice(0, 4),
          { scene: 'campus_coffee', caption: 'マイフォト', customUrl: dataUrl },
        ]);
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
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, 4 - gatePhotos.length));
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
          const dataUrl = await compressImageFileToDataUrl(file, 1280);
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
            return [...prev, ...fresh].slice(0, 4);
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
      .filter((p) => Boolean(p.customUrl))
      .map((p) => ({ ...p, caption: (p.caption ?? '').trim().slice(0, 20) }));

    const isAvatarMode =
      uploaded.length === 1 && Boolean(uploaded[0]?.customUrl?.startsWith('/assets/doodles/doodle_'));

    if (!isAvatarMode && uploaded.length < 1) {
      setWizardStep(1);
      setWizardError('写真を1枚以上登録するか、アバターから1つ選択してください');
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

  const handleSaveMyCard = () => {
    const cleanNick = draftNickname.trim().slice(0, 24);
    if (!cleanNick) {
      props.onToast?.('ニックネームを入力してください');
      return;
    }
    const validPhotos = draftPhotos.filter((p) => Boolean(p.customUrl)).map((p) => ({
      ...p,
      caption: (p.caption ?? '').trim().slice(0, 20),
    }));
    const finalPhotos: KomaPhotoItem[] =
      validPhotos.length > 0 ? validPhotos : [{ scene: 'campus_coffee', caption: 'キャンパスアバター' }];
    const cleanQa = draftQa.slice(0, 5);
    writeCachedJson(qaStorageKey, cleanQa);
    void saveQaToSupabase(cleanQa);
    props.onUpdateMyKomaProfile({
      nickname: cleanNick,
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
    handleUploadKomaPhoto,
    handleCreatePrivateCard,
    handleGatePhotoUpload,
    handleCompletePhotoGate,
    handleSaveMyCard,
  };
}
