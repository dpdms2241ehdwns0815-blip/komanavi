'use client';

import { useEffect, useState } from 'react';
import {
  acceptRemoteChatInvitation, declineRemoteChatInvitation, listRemoteChatInvitations,
} from '@/lib/komanaviService';

export function ChatInvitationInbox({ onAccepted }: { onAccepted?: () => void } = {}) {
  const [invitations, setInvitations] = useState<Awaited<ReturnType<typeof listRemoteChatInvitations>>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void listRemoteChatInvitations().then((rows) => { if (active) setInvitations(rows); });
    return () => { active = false; };
  }, []);

  async function respond(roomId: string, accept: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const ok = await (accept ? acceptRemoteChatInvitation : declineRemoteChatInvitation)(roomId);
      if (ok) {
        setInvitations((rows) => rows.filter((row) => row.room_id !== roomId));
        if (accept) onAccepted?.();
      }
      else setError('処理できませんでした。もう一度お試しください。');
    } catch {
      setError('処理できませんでした。もう一度お試しください。');
    } finally { setBusy(false); }
  }

  if (!invitations.length && !error) return null;
  return (
    <section aria-label="チャットへの招待" className="kn-section-card mb-3 divide-y divide-[var(--kn-border-subtle)]">
      {invitations.map((invitation) => (
        <div key={invitation.room_id} className="px-4 py-3.5 space-y-2">
          <p className="text-[13px] font-bold text-[var(--kn-text-primary)]">{invitation.title || 'チャット'}への招待</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void respond(invitation.room_id, true)}
              className="px-3 py-1 kn-control bg-[var(--kn-brand)] text-[var(--kn-brand-ink)] text-[11px] font-bold">参加する</button>
            <button type="button" disabled={busy} onClick={() => void respond(invitation.room_id, false)}
              className="px-3 py-1 text-[11px] text-[var(--kn-text-secondary)]">辞退する</button>
          </div>
        </div>
      ))}
      {error && <p role="alert" className="px-4 py-3 text-[12px] text-[var(--kn-text-secondary)]">{error}</p>}
    </section>
  );
}
