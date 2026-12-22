'use client';

import { useEffect, useRef, useState } from 'react';
import { MyPageAccountSection } from '@/components/MyPageAccountSection';
import { TelegramAttachSheetModal } from '@/components/chat/TelegramAttachSheetModal';
import { BoardPostCreateOverlay, type ComposeImageDraft } from '@/components/board/BoardPostCreateOverlay';
import { useKomaTomoProfileEditor } from '@/components/koma/useKomaTomoProfileEditor';

const tile = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function BoardCheck({ close }: { close: () => void }) {
  const [composeAnon, setComposeAnon] = useState(true);
  const [composeHdMode, setComposeHdMode] = useState(false);
  const [composeBody, setComposeBody] = useState('First text\n[[img:1]]\nLast text');
  const [composeTitle, setComposeTitle] = useState('');
  const images = useRef<ComposeImageDraft[]>([{
    localId: 'photo', file: new File([], 'photo.gif'), previewUrl: tile, status: 'ready', mode: 'standard',
    result: { url: tile, thumbUrl: tile, width: 400, height: 250 },
  }]);
  const bodyPastePendingRef = useRef(false);
  return <BoardPostCreateOverlay values={{
    props: { isGuest: false, nickname: 'Fixture' } as Parameters<typeof BoardPostCreateOverlay>[0]['values']['props'],
    showCompose: true, composeBoard: '何でも板', composeTitle, composeBody, composeImages: images.current,
    composeEmbedUrl: '', composePreviewUrls: [], myCourseTagOptions: [], effectiveMaxBoardImages: 4,
    composeAnon, setComposeAnon, composeHdMode, setComposeHdMode, setComposeTitle, setComposeBody,
    bodyPastePendingRef, setComposeBodyIncludeTrailing: () => {}, closeComposeWithCleanup: close,
  }} />;
}

const voiceProfile: Parameters<typeof useKomaTomoProfileEditor>[0] = {
  userId: '55555555-5555-4555-8555-555555555555', myName: 'Fixture',
  myFaculty: '', myYear: '', myPhotos: [], myKonomiCards: [], myPurposeBadge: '学内交流',
  mySpecs: { age: '', birthplace: '', mbti: '', holiday: '', meetPref: '', bio: '' },
  myShowFaculty: true, myShowGrade: true, onUpdateMyKomaProfile() {},
};
function VoiceCheck({ setAction }: { setAction: (text: string) => void }) {
  const voice = useKomaTomoProfileEditor(voiceProfile, false);
  const { setMyEditOpen } = voice;
  useEffect(() => { setMyEditOpen(true); }, [setMyEditOpen]);
  return <>
    <button onClick={voice.toggleKomaVoiceRecord}>{voice.recordButtonLabel}</button>
    <button onClick={async () => { if (await voice.saveVoiceIntro()) setAction('Saved fixture'); }}>Save voice fixture</button>
    {voice.voiceError && <p role="alert">{voice.voiceError}</p>}
    <audio controls src={voice.voiceIntro?.url} />
  </>;
}

export default function Page() {
  const [view, setView] = useState('account');
  const [tab, setTab] = useState<'gallery' | 'file' | 'location' | null>(null);
  const [action, setAction] = useState('');
  return <main className="komanavi-app-frame">
    <div id="komanavi-modal-root" />
    <nav className="flex flex-wrap gap-2">
      <button onClick={() => setView('account')}>Account check</button>
      <button onClick={() => { setView('attach'); setTab('gallery'); }}>Attachment check</button>
      <button onClick={() => setView('board')}>Board check</button>
      <button onClick={() => setView('voice')}>Voice check</button>
    </nav>
    <output>{action}</output>
    {view === 'account' && <MyPageAccountSection uni="立命館大学" onLogout={() => {}} onDeleteAccount={() => setAction('Deleted fixture')} />}
    {view === 'attach' && <TelegramAttachSheetModal
      openTab={tab} onChangeTab={setTab} threadId="fixture" onStartVoiceRecording={() => {}}
      onSendAttachment={(attachment) => setAction(attachment.text ?? '')}
    />}
    {view === 'board' && <BoardCheck close={() => setView('account')} />}
    {view === 'voice' && <VoiceCheck setAction={setAction} />}
  </main>;
}
