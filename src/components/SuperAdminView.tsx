import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ArrowLeft,
  Check,
  X,
  UserMinus,
  Phone,
  Clock,
  Store as StoreIcon,
  Minus,
  Plus,
  AlertCircle,
} from 'lucide-react';
import { AccessRequest, Store } from '../types';
import { KakaoUser } from '../services/kakaoService';
import {
  DEFAULT_MAX_MANAGERS,
  isSuperAdmin,
  normalizeKakaoId,
} from '../constants/admin';
import {
  subscribeToAccessRequests,
  approveAccessRequestInFirestore,
  rejectAccessRequestInFirestore,
  revokeManagerFromStoreInFirestore,
  updateStoreMaxManagersInFirestore,
  getStoreManagerIds,
  isNewStoreRequest,
  createStoreForOwnerInFirestore,
} from '../services/firestoreService';

interface SuperAdminViewProps {
  kakaoUser: KakaoUser | null;
  stores: Store[];
  onBack: () => void;
}

const STATUS_LABEL: Record<AccessRequest['status'], string> = {
  pending: '대기중',
  approved: '승인됨',
  rejected: '거절됨',
  revoked: '해제됨',
};

const STATUS_STYLE: Record<AccessRequest['status'], string> = {
  pending: 'bg-amber-100 text-amber-800 border-amber-200',
  approved: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  rejected: 'bg-stone-100 text-stone-600 border-stone-200',
  revoked: 'bg-rose-100 text-rose-700 border-rose-200',
};

export const SuperAdminView: React.FC<SuperAdminViewProps> = ({
  kakaoUser,
  stores,
  onBack,
}) => {
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [tab, setTab] = useState<'pending' | 'stores' | 'history'>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showCreateStore, setShowCreateStore] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newOwnerKakaoId, setNewOwnerKakaoId] = useState('');

  const authorized = isSuperAdmin(kakaoUser?.id);

  useEffect(() => {
    if (!authorized) return;
    const unsubscribe = subscribeToAccessRequests((list) => {
      setRequests(list);
    });
    return () => unsubscribe();
  }, [authorized]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 3500);
  };

  if (!authorized || !kakaoUser) {
    return (
      <div className="min-h-screen w-full bg-stone-100 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded-3xl border border-stone-200 shadow-lg p-6 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-stone-900">접근 권한이 없습니다</h2>
            <p className="text-xs text-stone-500 mt-1">
              운영자 승인 관리 페이지는 지정된 운영자 계정으로만 열 수 있습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="w-full py-2.5 bg-stone-900 text-white text-sm font-bold rounded-xl"
          >
            돌아가기
          </button>
        </div>
      </div>
    );
  }

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const historyRequests = requests.filter((r) => r.status !== 'pending');
  const pendingPhoneCounts = pendingRequests.reduce<Record<string, number>>((acc, r) => {
    const cleanPhone = (r.requesterPhone || '').replace(/[^0-9]/g, '');
    if (cleanPhone) acc[cleanPhone] = (acc[cleanPhone] || 0) + 1;
    return acc;
  }, {});

  const handleApprove = async (req: AccessRequest) => {
    const isNew = isNewStoreRequest(req);
    setBusyId(req.id);
    try {
      await approveAccessRequestInFirestore(req, kakaoUser.id);
      if (isNew) {
        showNotice('ok', `독립 농장 '${req.storeName}'을 생성하고 ${req.requesterName}님을 대표로 승인했습니다.`);
      } else {
        showNotice('ok', `'${req.storeName}' 합류 요청을 승인했습니다. (${req.requesterName})`);
      }
    } catch (err: any) {
      showNotice('err', err?.message || '승인 처리 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateStoreDirectly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim()) {
      showNotice('err', '새 농장 이름을 입력해주세요.');
      return;
    }
    setBusyId('create_store');
    try {
      const created = await createStoreForOwnerInFirestore({
        storeName: newStoreName.trim(),
        ownerName: newOwnerName.trim(),
        ownerPhone: newOwnerPhone.trim(),
        ownerKakaoId: newOwnerKakaoId.trim(),
      });
      setNewStoreName('');
      setNewOwnerName('');
      setNewOwnerPhone('');
      setNewOwnerKakaoId('');
      setShowCreateStore(false);
      showNotice('ok', `새 독립 농장 '${created.name}'을 생성했습니다.`);
    } catch (err: any) {
      showNotice('err', err?.message || '새 농장 생성 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: AccessRequest) => {
    setBusyId(req.id);
    try {
      await rejectAccessRequestInFirestore(req.id, kakaoUser.id);
      showNotice('ok', `${req.requesterName} 요청을 거절했습니다.`);
    } catch (err: any) {
      showNotice('err', err?.message || '거절 처리 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (store: Store, targetId: string) => {
    const cleanTarget = normalizeKakaoId(targetId);
    if (isSuperAdmin(cleanTarget)) {
      showNotice('err', '운영자 본인 계정은 여기서 해제할 수 없습니다.');
      return;
    }
    const confirmed = window.confirm(
      `'${store.name}'에서 카카오 ID ${cleanTarget} 계정의 관리자 권한을 해제하시겠습니까?`
    );
    if (!confirmed) return;

    const key = `${store.id}_${cleanTarget}`;
    setBusyId(key);
    try {
      await revokeManagerFromStoreInFirestore(store.id, cleanTarget, kakaoUser.id);
      showNotice('ok', `권한을 해제했습니다. (${cleanTarget})`);
    } catch (err: any) {
      showNotice('err', err?.message || '권한 해제 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdjustMaxManagers = async (store: Store, delta: number) => {
    const current = store.maxManagers ?? DEFAULT_MAX_MANAGERS;
    const next = Math.max(1, Math.min(20, current + delta));
    if (next === current) return;

    setBusyId(`limit_${store.id}`);
    try {
      await updateStoreMaxManagersInFirestore(store.id, next);
      showNotice('ok', `'${store.name}' 최대 관리자 인원을 ${next}명으로 변경했습니다.`);
    } catch (err: any) {
      showNotice('err', err?.message || '인원 제한 변경 중 오류가 발생했습니다.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-screen w-full bg-stone-100 text-stone-900">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-stone-900 text-white border-b border-stone-800">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 transition shrink-0"
              aria-label="돌아가기"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <h1 className="text-sm sm:text-base font-black truncate">운영자 승인 관리</h1>
              </div>
              <p className="text-[11px] font-mono text-stone-400 truncate">
                운영자 ID: {normalizeKakaoId(kakaoUser.id)}
              </p>
            </div>
          </div>

          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 shrink-0">
            대기 {pendingRequests.length}건
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-3 sm:p-5 space-y-4">
        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-bold ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 sm:gap-1.5 bg-white p-1 sm:p-1.5 rounded-2xl border border-stone-200">
          {(
            [
              { id: 'pending', label: `승인 대기 (${pendingRequests.length})` },
              { id: 'stores', label: `상점·인원 (${stores.length})` },
              { id: 'history', label: `처리 이력 (${historyRequests.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-2 px-1 sm:px-2 rounded-xl text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
                tab === item.id
                  ? 'bg-stone-900 text-white shadow-xs'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* TAB 1: PENDING */}
        {tab === 'pending' && (
          <section className="space-y-2.5">
            {pendingRequests.length === 0 ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center text-sm text-stone-500">
                현재 대기 중인 승인 요청이 없습니다.
              </div>
            ) : (
              pendingRequests.map((req) => {
                const isNew = isNewStoreRequest(req);
                const targetStore = !isNew ? stores.find((s) => s.id === req.storeId) : undefined;
                const currentCount = targetStore ? getStoreManagerIds(targetStore).length : 0;
                const maxCount = targetStore?.maxManagers ?? DEFAULT_MAX_MANAGERS;
                const cleanPhone = (req.requesterPhone || '').replace(/[^0-9]/g, '');
                const isDupPhone = cleanPhone && (pendingPhoneCounts[cleanPhone] || 0) > 1;

                return (
                  <div
                    key={req.id}
                    className={`bg-white rounded-2xl p-4 space-y-3 shadow-xs border-2 ${
                      isNew ? 'border-blue-200' : 'border-stone-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[11px] font-black px-2 py-0.5 rounded-full border ${
                              isNew
                                ? 'bg-blue-100 text-blue-800 border-blue-200'
                                : 'bg-stone-100 text-stone-700 border-stone-300'
                            }`}
                          >
                            {isNew ? '신규 농장' : '기존 합류'}
                          </span>
                          <span className="text-sm font-black text-stone-900">{req.requesterName}</span>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border bg-amber-100 text-amber-800 border-amber-200">
                            대기
                          </span>
                          {isDupPhone && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border bg-rose-50 text-rose-700 border-rose-200">
                              동일 번호 중복
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-600 mt-1.5 flex items-center gap-2 flex-wrap">
                          <a
                            href={`tel:${req.requesterPhone.replace(/[^0-9]/g, '')}`}
                            className="inline-flex items-center gap-1 font-mono font-bold text-stone-900 underline"
                          >
                            <Phone className="w-3 h-3" />
                            {req.requesterPhone}
                          </a>
                          <span className="text-stone-400">·</span>
                          <span className="font-bold text-stone-900">
                            {isNew ? `희망: ${req.storeName}` : `${req.storeName} (${currentCount}/${maxCount}명)`}
                          </span>
                        </div>
                        <p className={`text-[11px] mt-1 font-medium ${isNew ? 'text-blue-700' : 'text-stone-500'}`}>
                          {isNew
                            ? '승인 시 기존 농장과 분리된 새 독립 농장이 생성됩니다.'
                            : '승인 시 위 기존 농장의 공동 관리자로 추가됩니다.'}
                        </p>
                        <div className="text-[11px] text-stone-500 mt-1 font-mono">
                          카카오: {req.kakaoNickname} ({req.kakaoUserId})
                        </div>
                        <div className="text-[10.5px] text-stone-400 mt-0.5 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(req.updatedAt).toLocaleString('ko-KR')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleApprove(req)}
                        className={`py-2.5 text-white text-xs font-black rounded-xl transition flex items-center justify-center gap-1 disabled:opacity-50 ${
                          isNew ? 'bg-blue-600 hover:bg-blue-700' : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        <Check className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">{isNew ? '승인 · 새 농장 자동생성' : '합류 승인'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleReject(req)}
                        className="py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1 disabled:opacity-50"
                      >
                        <X className="w-4 h-4" />
                        <span>거절</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 2: STORES & MANAGERS */}
        {tab === 'stores' && (
          <section className="space-y-3">
            <button
              type="button"
              onClick={() => setShowCreateStore((v) => !v)}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-2xl flex items-center justify-center gap-1.5 shadow-xs transition"
            >
              <Plus className="w-4 h-4" />
              <span>{showCreateStore ? '새 농장 추가 닫기' : '새 독립 농장 직접 추가'}</span>
            </button>

            {showCreateStore && (
              <form
                onSubmit={handleCreateStoreDirectly}
                className="bg-white rounded-2xl border-2 border-blue-200 p-4 space-y-2.5 shadow-xs text-xs"
              >
                <p className="font-black text-stone-900">새 독립 농장 생성 (기존 농장과 완전 분리)</p>
                <input
                  type="text"
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="농장 이름 * (예: 한라산 감귤농장)"
                  required
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl font-bold"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newOwnerName}
                    onChange={(e) => setNewOwnerName(e.target.value)}
                    placeholder="대표자 성함"
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl font-semibold"
                  />
                  <input
                    type="tel"
                    value={newOwnerPhone}
                    onChange={(e) => setNewOwnerPhone(e.target.value)}
                    placeholder="대표자 전화번호"
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl font-mono"
                  />
                </div>
                <input
                  type="text"
                  value={newOwnerKakaoId}
                  onChange={(e) => setNewOwnerKakaoId(e.target.value)}
                  placeholder="대표자 카카오 숫자 ID (선택 · 나중에 승인 가능)"
                  className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl font-mono"
                />
                <button
                  type="submit"
                  disabled={busyId === 'create_store'}
                  className="w-full py-2.5 bg-stone-900 hover:bg-black text-white font-black rounded-xl disabled:opacity-50"
                >
                  {busyId === 'create_store' ? '생성 중...' : '독립 농장 생성하기'}
                </button>
              </form>
            )}

            {stores.map((store) => {
              const managerIds = getStoreManagerIds(store);
              const maxManagers = store.maxManagers ?? DEFAULT_MAX_MANAGERS;
              const ownerId = normalizeKakaoId(store.ownerKakaoId);

              return (
                <div
                  key={store.id}
                  className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-stone-100">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <StoreIcon className="w-4 h-4 text-stone-700 shrink-0" />
                        <h3 className="text-sm font-black text-stone-900 truncate">{store.name}</h3>
                      </div>
                      <p className="text-[11px] text-stone-500 mt-0.5 font-mono">
                        대표전화: {store.ownerPhone || '-'}
                      </p>
                    </div>

                    {/* Seat limit stepper */}
                    <div className="flex items-center gap-1.5 bg-stone-50 border border-stone-200 rounded-xl px-2 py-1 shrink-0">
                      <span className="text-[11px] font-bold text-stone-600 mr-1">
                        인원 {managerIds.length}/{maxManagers}
                      </span>
                      <button
                        type="button"
                        disabled={busyId === `limit_${store.id}` || maxManagers <= 1}
                        onClick={() => handleAdjustMaxManagers(store, -1)}
                        className="w-6 h-6 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-stone-700 disabled:opacity-40"
                        aria-label="인원 감소"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `limit_${store.id}` || maxManagers >= 20}
                        onClick={() => handleAdjustMaxManagers(store, 1)}
                        className="w-6 h-6 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-stone-700 disabled:opacity-40"
                        aria-label="인원 증가"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {managerIds.length === 0 ? (
                      <p className="text-xs text-stone-400">등록된 관리자가 없습니다.</p>
                    ) : (
                      managerIds.map((id) => {
                        const isOwner = id === ownerId;
                        const isSelf = isSuperAdmin(id);
                        return (
                          <div
                            key={id}
                            className="flex items-center justify-between gap-2 px-3 py-2 bg-stone-50 rounded-xl text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-stone-900">{id}</span>
                              {isOwner && (
                                <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-200 text-stone-700">
                                  대표
                                </span>
                              )}
                              {isSelf && (
                                <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                  운영자
                                </span>
                              )}
                            </div>
                            {!isSelf && (
                              <button
                                type="button"
                                disabled={busyId === `${store.id}_${id}`}
                                onClick={() => handleRevoke(store, id)}
                                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 disabled:opacity-50"
                              >
                                <UserMinus className="w-3 h-3" />
                                <span>해제</span>
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* TAB 3: HISTORY */}
        {tab === 'history' && (
          <section className="space-y-2">
            {historyRequests.length === 0 ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center text-sm text-stone-500">
                처리된 승인 이력이 없습니다.
              </div>
            ) : (
              historyRequests.map((req) => {
                const isNew = isNewStoreRequest(req);
                return (
                  <div
                    key={req.id}
                    className="bg-white rounded-2xl border border-stone-200 p-3.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[10px] font-black px-1.5 py-0.5 rounded-full border ${
                            isNew
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-stone-100 text-stone-600 border-stone-200'
                          }`}
                        >
                          {isNew ? '신규 농장' : '기존 합류'}
                        </span>
                        <span className="font-bold text-stone-900">{req.requesterName}</span>
                        <span className="font-mono text-stone-500">{req.requesterPhone}</span>
                      </div>
                      <div className="text-[11px] text-stone-500 mt-0.5 truncate">
                        {req.storeName} · ID {req.kakaoUserId}
                        {req.createdStoreId ? ` · 농장ID ${req.createdStoreId}` : ''} ·{' '}
                        {new Date(req.updatedAt).toLocaleString('ko-KR')}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                        STATUS_STYLE[req.status]
                      }`}
                    >
                      {STATUS_LABEL[req.status]}
                    </span>
                  </div>
                );
              })
            )}
          </section>
        )}
      </main>
    </div>
  );
};
