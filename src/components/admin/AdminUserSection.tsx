'use client';

import { useCallback, useEffect, useState } from 'react';
import { UNIVERSITIES } from '@/data/universities';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface AdminUserRow {
  id: string;
  university_id: string;
  nickname: string;
  faculty: string | null;
  grade: string | null;
  exp_points: number | null;
  created_at: string;
}

interface AdminUserSectionProps {
  selectedAdminUniId: string;
  refreshKey: number;
  handleAddUserStrike: (userId: string) => Promise<void>;
  openAppForUniversity: (uniId: string) => void;
}

function getUniNameFromId(uniId: string): string {
  return UNIVERSITIES.find((u) => u.id === uniId)?.name ?? uniId;
}

export default function AdminUserSection({
  selectedAdminUniId,
  refreshKey,
  handleAddUserStrike,
  openAppForUniversity,
}: AdminUserSectionProps) {
  const [adminUsers, setAdminUsers] = useState<AdminUserRow[]>([]);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userFilterAllUnis, setUserFilterAllUnis] = useState(false);

  const loadAdminUsers = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return;
    let uQuery = supabase
      .from('users')
      .select('id, university_id, nickname, faculty, grade, exp_points, created_at')
      .order('created_at', { ascending: false })
      .limit(80);
    if (!userFilterAllUnis) {
      uQuery = uQuery.eq('university_id', selectedAdminUniId);
    }
    if (userSearchQuery.trim()) {
      uQuery = uQuery.ilike('nickname', `%${userSearchQuery.trim()}%`);
    }
    const uRes = await uQuery;
    setAdminUsers((uRes.data as AdminUserRow[] | null) ?? []);
  }, [selectedAdminUniId, userFilterAllUnis, userSearchQuery]);

  useEffect(() => {
    void loadAdminUsers();
  }, [loadAdminUsers, refreshKey]);

  return (
              <div className="bg-[var(--kn-surface)] rounded-[22px] p-4 sm:p-5 shadow-[var(--kn-shadow-xs)] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--kn-border-subtle)]">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--kn-text-primary)]">
                      登録会員一覧（{userFilterAllUnis ? '全55大学' : getUniNameFromId(selectedAdminUniId)}）
                    </h3>
                    <p className="text-[11px] text-[var(--kn-text-secondary)]">実登録プロフィール一覧・警告管理</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => setUserFilterAllUnis((v) => !v)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold ${
                        userFilterAllUnis
                          ? 'bg-[#191F28] text-[#FFFFFF]'
                          : 'bg-[var(--kn-surface-subtle)] text-[var(--kn-text-secondary)]'
                      }`}
                    >
                      {userFilterAllUnis ? '全大学表示中' : '選択大学のみ'}
                    </button>
                    <input
                      type="text"
                      value={userSearchQuery}
                      onChange={(e) => setUserSearchQuery(e.target.value)}
                      placeholder="ニックネーム検索"
                      className="kn-input flex-1 sm:w-44 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void loadAdminUsers()}
                      className="px-3 py-1.5 rounded-xl bg-[#191F28] text-[#FFFFFF] text-xs font-bold shrink-0"
                    >
                      検索
                    </button>
                  </div>
                </div>

                {adminUsers.length === 0 ? (
                  <p className="text-xs text-[var(--kn-text-muted)] py-4 text-center">該当する会員データがありません。</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--kn-border-subtle)] text-[var(--kn-text-muted)]">
                          <th className="py-2 pr-3">大学</th>
                          <th className="py-2 pr-3">ニックネーム</th>
                          <th className="py-2 pr-3">学部・学年</th>
                          <th className="py-2 pr-3">EXP</th>
                          <th className="py-2 pr-3">登録日</th>
                          <th className="py-2 text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--kn-border-subtle)]">
                        {adminUsers.map((u) => (
                          <tr key={u.id}>
                            <td className="py-2.5 pr-3 font-medium text-[var(--kn-text-secondary)]">{getUniNameFromId(u.university_id)}</td>
                            <td className="py-2.5 pr-3 font-bold">{u.nickname || '未設定'}</td>
                            <td className="py-2.5 pr-3 text-[var(--kn-text-secondary)]">
                              {[u.faculty, u.grade].filter(Boolean).join(' · ') || '-'}
                            </td>
                            <td className="py-2.5 pr-3 font-num">{u.exp_points ?? 0}</td>
                            <td className="py-2.5 pr-3 font-num text-[var(--kn-text-muted)]">{u.created_at?.slice(0, 10)}</td>
                            <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => void handleAddUserStrike(u.id)}
                                className="px-2 py-1 rounded-lg bg-[#FFF9E7] text-[#333D4B] text-[10.5px] font-bold"
                              >
                                警告+1
                              </button>
                              <button
                                type="button"
                                onClick={() => openAppForUniversity(u.university_id)}
                                className="px-2 py-1 rounded-lg bg-[var(--kn-surface-subtle)] text-[var(--kn-text-primary)] text-[10.5px] font-bold"
                              >
                                開く
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
  );
}
