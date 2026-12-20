'use client';

import type { ClubJoinRequest } from '@/lib/campusGroups';
import { UserAvatar } from '@/components/UserAvatar';
import { resolveKomaMemberAvatar } from '@/components/koma/komaShared';

interface CampusGroupJoinRequestModalProps {
  pendingRequests: ClubJoinRequest[];
  myName: string;
  myDoodleIdx: number;
  myAvatarUrl?: string | null;
  onApproveJoinRequest: (reqId: string) => void;
  onRejectJoinRequest: (reqId: string) => void;
}

export function CampusGroupJoinRequestModal({
  pendingRequests,
  myName,
  myDoodleIdx,
  myAvatarUrl,
  onApproveJoinRequest,
  onRejectJoinRequest,
}: CampusGroupJoinRequestModalProps) {
  return (
    <>
              {/* Pending Approval Queue */}
              {pendingRequests.length > 0 && (
                <div className="space-y-2">
                  <div className="px-1 text-[12px] font-semibold text-[var(--kn-text-muted)] tabular-nums">
                    参加申請 ({pendingRequests.length})
                  </div>
                  <div className="kn-section-card divide-y divide-[var(--kn-border-subtle)] overflow-hidden">
                    {pendingRequests.map((req) => {
                      const reqAv = resolveKomaMemberAvatar(
                        req.name,
                        myName,
                        myDoodleIdx,
                        myAvatarUrl,
                        undefined,
                        { id: req.userId, doodleIdx: req.doodleIdx, avatarUrl: req.avatarUrl }
                      );
                      return (
                        <div key={req.id} className="p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar doodleIdx={reqAv.doodleIdx} customPhotoUrl={reqAv.photoUrl} sizeClass="w-9 h-9 shrink-0" />
                              <div className="min-w-0">
                                <div className="text-[14px] font-semibold text-[var(--kn-text-primary)] truncate">{req.name}</div>
                                <div className="text-[12px] text-[var(--kn-text-muted)] truncate">
                                  {req.campusMeta} · {req.preferredTime}
                                  {req.attributeSummary ? ` · ${req.attributeSummary}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onRejectJoinRequest(req.id)}
                                className="min-h-[36px] px-3.5 py-1.5 kn-control bg-[var(--kn-surface-subtle)] hover:bg-[var(--kn-surface-hover)] text-[12px] font-semibold text-[var(--kn-text-secondary)] whitespace-nowrap transition-colors kn-press smooth-tap"
                              >
                                却下
                              </button>
                              <button
                                type="button"
                                onClick={() => onApproveJoinRequest(req.id)}
                                className="min-h-[36px] px-3.5 py-1.5 kn-control bg-[var(--kn-brand)] hover:bg-[var(--kn-brand-hover)] text-[var(--kn-brand-ink)] text-[12px] font-bold whitespace-nowrap transition-colors kn-press smooth-tap"
                              >
                                承認
                              </button>
                            </div>
                          </div>
                          {req.intro && <p className="text-[13px] text-[var(--kn-text-secondary)] break-words">{req.intro}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
    </>
  );
}
