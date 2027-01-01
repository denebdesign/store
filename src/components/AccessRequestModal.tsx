import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Clock,
  AlertCircle,
  Phone,
  User,
  RefreshCw,
  ShoppingBag,
  X,
  XCircle,
  Store as StoreIcon,
  Users,
  Search,
  CheckCircle2,
  Link2,
} from 'lucide-react';
import { KakaoUser } from '../services/kakaoService';
import { AccessRequest, AccessRequestType, Store } from '../types';
import {
  DEFAULT_MAX_MANAGERS,
  formatKoreanPhone,
  isValidKoreanPhone,
  normalizeKakaoId,
} from '../constants/admin';
import {
  submitAccessRequestInFirestore,
  isNewStoreRequest,
  findStoresByInviteCodeOrPhoneInFirestore,
  getStoreManagerIds,
  normalizeInviteCode,
} from '../services/firestoreService';

interface AccessRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  kakaoUser: KakaoUser | null;
  defaultStore: Store | null;
  initialInviteCode?: string;
  existingRequest: AccessRequest | null;
  onRequestSubmitted: (req: AccessRequest) => void;
  onRefreshStatus: () => Promise<void>;
  onGoCustomerView: () => void;
}

export const AccessRequestModal: React.FC<AccessRequestModalProps> = ({
  isOpen,
  onClose,
  kakaoUser,
  defaultStore,
  initialInviteCode,
  existingRequest,
  onRequestSubmitted,
  onRefreshStatus,
  onGoCustomerView,
}) => {
  const [requestType, setRequestType] = useState<AccessRequestType>('new_store');
  const [newStoreName, setNewStoreName] = useState<string>('');
  const [lookupInput, setLookupInput] = useState<string>('');
  const [isLookingUp, setIsLookingUp] = useState<boolean>(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [matchedStores, setMatchedStores] = useState<Store[]>([]);
  const [selectedStore, setSelectedStore] = useState<Store | null>(null);

  const [requesterName, setRequesterName] = useState<string>(kakaoUser?.nickname || '');
  const [requesterPhone, setRequesterPhone] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [forceResubmitForm, setForceResubmitForm] = useState(false);

  const runStoreLookup = useCallback(async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setLookupError('초대 코드(6자리) 또는 대표 사장님 휴대폰 번호를 입력해주세요.');
      return;
    }

    setLookupError(null);
    setErrorMsg(null);
    setIsLookingUp(true);
    try {
      const results = await findStoresByInviteCodeOrPhoneInFirestore(trimmed);
      if (results.length === 0) {
        setMatchedStores([]);
        setSelectedStore(null);
        setLookupError('일치하는 농장을 찾지 못했습니다. 초대 코드(6자리)나 대표 번호를 다시 확인해주세요.');
      } else {
        setMatchedStores(results);
        setSelectedStore(results.length === 1 ? results[0] : null);
      }
    } catch {
      setMatchedStores([]);
      setSelectedStore(null);
      setLookupError('농장 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
    } finally {
      setIsLookingUp(false);
    }
  }, []);

  useEffect(() => {
    if (kakaoUser?.nickname && !requesterName) {
      setRequesterName(kakaoUser.nickname);
    }
  }, [kakaoUser?.nickname, requesterName]);

  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);
    setInfoMsg(null);
    setLookupError(null);
    setForceResubmitForm(false);

    const cleanInvite = normalizeInviteCode(initialInviteCode);
    if (cleanInvite) {
      setRequestType('join_store');
      setLookupInput(cleanInvite);
      runStoreLookup(cleanInvite);
      return;
    }

    if (existingRequest) {
      const existingIsNew = isNewStoreRequest(existingRequest);
      setRequestType(existingIsNew ? 'new_store' : 'join_store');
      if (!existingIsNew && defaultStore && defaultStore.id === existingRequest.storeId) {
        setMatchedStores([defaultStore]);
        setSelectedStore(defaultStore);
      } else {
        setMatchedStores([]);
        setSelectedStore(null);
      }
    } else {
      setRequestType('new_store');
      setMatchedStores([]);
      setSelectedStore(null);
      setLookupInput('');
    }
  }, [isOpen, existingRequest, initialInviteCode, defaultStore, runStoreLookup]);

  if (!isOpen || !kakaoUser) return null;

  const currentStatus = !forceResubmitForm ? existingRequest?.status : undefined;
  const cleanKakaoId = normalizeKakaoId(kakaoUser.id);
  const existingIsNewStore = existingRequest ? isNewStoreRequest(existingRequest) : true;

  const selectedCount = selectedStore ? getStoreManagerIds(selectedStore).length : 0;
  const selectedMax = selectedStore?.maxManagers ?? DEFAULT_MAX_MANAGERS;
  const isSelectedStoreFull = Boolean(selectedStore && selectedCount >= selectedMax);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (requestType === 'new_store' && !newStoreName.trim()) {
      setErrorMsg('개설할 농장(상점) 이름을 입력해주세요.');
      return;
    }
    if (requestType === 'join_store') {
      if (!selectedStore) {
        setErrorMsg('먼저 초대 코드 또는 대표 휴대폰 번호로 합류할 농장을 찾아 선택해주세요.');
        return;
      }
      if (isSelectedStoreFull) {
        setErrorMsg(`선택한 농장의 관리자 허용 인원(${selectedMax}명)이 가득 찼습니다. 대표 사장님께 문의해주세요.`);
        return;
      }
    }
    if (!requesterName.trim()) {
      setErrorMsg('신청자 이름(성함)을 입력해주세요.');
      return;
    }
    if (!isValidKoreanPhone(requesterPhone)) {
      setErrorMsg('올바른 휴대폰 번호(10~11자리)를 입력해주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await submitAccessRequestInFirestore({
        requestType,
        storeId: requestType === 'new_store' ? 'new' : selectedStore!.id,
        storeName: requestType === 'new_store' ? newStoreName.trim() : selectedStore!.name,
        kakaoUserId: cleanKakaoId,
        kakaoNickname: kakaoUser.nickname,
        kakaoProfileImage: kakaoUser.profileImage,
        requesterName: requesterName.trim(),
        requesterPhone: formatKoreanPhone(requesterPhone),
        role: requestType === 'new_store' ? 'owner' : 'staff',
      });
      setForceResubmitForm(false);
      onRequestSubmitted(created);
      setInfoMsg(
        requestType === 'new_store'
          ? '신규 농장 개설 요청이 접수되었습니다. 승인 후 독립된 내 농장이 생성됩니다.'
          : '기존 농장 합류 요청이 접수되었습니다.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message || '승인 요청 접수 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckApproval = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setIsRefreshing(true);
    try {
      await onRefreshStatus();
      setInfoMsg('최신 승인 상태를 확인했습니다. 아직 대기 중이라면 승인 후 다시 눌러주세요.');
    } catch (err: any) {
      setErrorMsg(err?.message || '승인 상태 확인 중 오류가 발생했습니다.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleResetLookup = () => {
    setMatchedStores([]);
    setSelectedStore(null);
    setLookupError(null);
    setLookupInput('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-stone-900/70 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto">
      <div
        className="w-full max-w-md bg-white rounded-3xl border border-stone-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-auto"
        id="access-request-modal"
      >
        {/* Header */}
        <div className="bg-stone-900 p-4 text-white">
          <div className="flex items-center justify-between mb-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-white/10 text-stone-200 rounded-full text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>사장님 계정 승인 절차</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-full text-stone-400 hover:text-white hover:bg-white/10 transition"
              aria-label="닫기"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <h3 className="text-base sm:text-lg font-black tracking-tight mt-1">
            {currentStatus === 'pending'
              ? '승인 대기 중입니다'
              : currentStatus === 'rejected'
              ? '승인 요청이 거절되었습니다'
              : currentStatus === 'revoked'
              ? '관리자 권한이 해제되었습니다'
              : '농장 개설 · 합류 승인 요청'}
          </h3>
          <p className="text-xs text-stone-300 mt-0.5">
            신규 농장은 완전히 분리된 독립 공간으로 개설됩니다.
          </p>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {/* Logged-in Kakao Account Info */}
          <div className="flex items-center gap-3 p-2.5 bg-stone-50 rounded-2xl border border-stone-200/80">
            {kakaoUser.profileImage ? (
              <img
                src={kakaoUser.profileImage}
                alt={kakaoUser.nickname}
                className="w-10 h-10 rounded-full border border-stone-200 shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-amber-400 text-stone-900 flex items-center justify-center font-black text-sm shrink-0">
                {(kakaoUser.nickname || '사').slice(0, 1)}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-black text-stone-900 truncate">
                {kakaoUser.nickname} 님
              </div>
              <div className="text-[11px] font-mono text-stone-500 truncate">
                카카오 고유 ID: {cleanKakaoId}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl flex items-start gap-1.5 text-xs font-medium text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800">
              {infoMsg}
            </div>
          )}

          {/* PENDING STATE */}
          {currentStatus === 'pending' && existingRequest && (
            <div className="space-y-3">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2 text-xs text-stone-700">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-black text-amber-900">
                    <Clock className="w-4 h-4 text-amber-600" />
                    <span>승인 확인 중</span>
                  </div>
                  <span
                    className={`text-[10px] font-black px-2 py-0.5 rounded-full border whitespace-nowrap ${
                      existingIsNewStore
                        ? 'bg-blue-100 text-blue-800 border-blue-200'
                        : 'bg-stone-100 text-stone-700 border-stone-300'
                    }`}
                  >
                    {existingIsNewStore ? '신규 농장 개설' : '기존 농장 합류'}
                  </span>
                </div>
                <div className="space-y-1 pt-1 border-t border-amber-200/70">
                  <div className="flex justify-between gap-2">
                    <span className="text-stone-500 shrink-0">
                      {existingIsNewStore ? '희망 농장명' : '요청 농장'}
                    </span>
                    <span className="font-bold text-stone-900 truncate">{existingRequest.storeName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">신청자</span>
                    <span className="font-bold text-stone-900">{existingRequest.requesterName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-500">전화번호</span>
                    <span className="font-mono font-bold text-stone-900">{existingRequest.requesterPhone}</span>
                  </div>
                </div>
                <p className="text-[11px] text-amber-800 leading-relaxed pt-1">
                  {existingIsNewStore
                    ? '운영자가 승인하면 기존 농장과 완전히 분리된 새 농장이 열립니다.'
                    : '운영자 또는 해당 농장 대표 사장님이 승인하면 바로 접속됩니다.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCheckApproval}
                disabled={isRefreshing}
                className="w-full py-3 bg-stone-900 hover:bg-black text-white font-black text-sm rounded-xl transition flex items-center justify-center gap-2"
                id="refresh-approval-status-btn"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? '확인 중...' : '승인 상태 다시 확인하기'}</span>
              </button>

              <button
                type="button"
                onClick={() => setForceResubmitForm(true)}
                className="w-full py-2 text-xs font-semibold text-stone-500 hover:text-stone-800 underline"
              >
                요청 구분 또는 정보 다시 입력하기
              </button>
            </div>
          )}

          {/* REJECTED / REVOKED STATE */}
          {(currentStatus === 'rejected' || currentStatus === 'revoked') && existingRequest && (
            <div className="space-y-3">
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-1.5 text-xs text-rose-900">
                <div className="flex items-center gap-1.5 font-black">
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>
                    {currentStatus === 'rejected'
                      ? `${existingRequest.storeName} 요청이 거절되었습니다.`
                      : `${existingRequest.storeName} 관리자 권한이 해제되었습니다.`}
                  </span>
                </div>
                <p className="text-[11px] text-rose-700 leading-relaxed">
                  이용이 필요하시면 운영자 또는 대표 사장님께 문의하신 뒤 아래 버튼으로 다시 요청해주세요.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setForceResubmitForm(true)}
                className="w-full py-3 bg-stone-900 hover:bg-black text-white font-black text-sm rounded-xl transition"
              >
                다시 승인 요청하기
              </button>
            </div>
          )}

          {/* REQUEST FORM */}
          {!currentStatus && (
            <form onSubmit={handleSubmit} className="space-y-3">
              {/* Two unmistakable request types */}
              <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-xl border border-stone-200">
                <button
                  type="button"
                  onClick={() => {
                    setRequestType('new_store');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black flex items-center justify-center gap-1 transition whitespace-nowrap ${
                    requestType === 'new_store'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-stone-600 hover:bg-white/70'
                  }`}
                >
                  <StoreIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>신규 농장 개설</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRequestType('join_store');
                    setErrorMsg(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black flex items-center justify-center gap-1 transition whitespace-nowrap ${
                    requestType === 'join_store'
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'text-stone-600 hover:bg-white/70'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>기존 농장 합류</span>
                </button>
              </div>

              {requestType === 'new_store' ? (
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    개설할 농장(상점) 이름 <span className="text-orange-600">*</span>
                  </label>
                  <div className="relative">
                    <StoreIcon className="w-4 h-4 text-blue-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={newStoreName}
                      onChange={(e) => setNewStoreName(e.target.value)}
                      placeholder="예: 한라산 감귤농장"
                      required
                      className="w-full pl-9 pr-3 py-2.5 bg-blue-50/40 border border-blue-300 rounded-xl text-sm font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-blue-600"
                      id="access-request-new-store-input"
                    />
                  </div>
                  <p className="text-[11px] text-blue-700 mt-1">
                    승인되면 기존 농장과 완전히 분리된 본인 전용 주문서가 새로 생성됩니다.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-stone-700">
                    합류할 농장 찾기 (가족 · 직원용) <span className="text-orange-600">*</span>
                  </label>

                  {/* No global store dropdown: find ONLY by exact invite code or owner phone */}
                  {!selectedStore ? (
                    <div className="space-y-2">
                      {initialInviteCode && isLookingUp && (
                        <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-[11px] font-semibold text-blue-800 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span>초대 링크의 농장을 확인하고 있습니다...</span>
                        </div>
                      )}

                      <div className="flex gap-1.5">
                        <div className="relative flex-1 min-w-0">
                          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={lookupInput}
                            onChange={(e) => {
                              setLookupInput(e.target.value);
                              setLookupError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                runStoreLookup(lookupInput);
                              }
                            }}
                            placeholder="초대 코드 6자리 또는 대표 번호"
                            className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-xs sm:text-sm font-mono font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-stone-900"
                            id="access-request-invite-input"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => runStoreLookup(lookupInput)}
                          disabled={isLookingUp}
                          className="px-3.5 py-2.5 bg-stone-900 hover:bg-black text-white text-xs font-black rounded-xl shrink-0 transition disabled:opacity-50 whitespace-nowrap"
                          id="access-request-lookup-btn"
                        >
                          {isLookingUp ? '조회중' : '찾기'}
                        </button>
                      </div>

                      {lookupError && (
                        <p className="text-[11px] text-rose-600 font-semibold leading-snug">
                          {lookupError}
                        </p>
                      )}

                      {/* Only if multiple stores share the exact same owner phone */}
                      {matchedStores.length > 1 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[11px] font-bold text-stone-600">
                            일치하는 농장이 {matchedStores.length}곳 있습니다. 합류할 곳을 선택해주세요.
                          </p>
                          {matchedStores.map((s) => {
                            const count = getStoreManagerIds(s).length;
                            const max = s.maxManagers ?? DEFAULT_MAX_MANAGERS;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => setSelectedStore(s)}
                                className="w-full px-3 py-2.5 bg-white hover:bg-stone-50 border border-stone-300 rounded-xl text-left flex items-center justify-between gap-2 text-xs transition"
                              >
                                <span className="font-black text-stone-900 truncate">{s.name}</span>
                                <span className="text-[11px] font-bold text-stone-500 shrink-0">
                                  {count}/{max}명
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <p className="text-[11px] text-stone-500 leading-relaxed">
                        대표 사장님께 받은 <b>초대 링크</b>로 접속하거나 <b>초대 코드(6자리)</b>·<b>대표 휴대폰 번호</b>를 입력하면 해당 농장만 안전하게 조회됩니다.
                      </p>
                    </div>
                  ) : (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="text-xs font-black text-stone-900 truncate">
                              {selectedStore.name}
                            </p>
                            <p className="text-[11px] text-emerald-800 font-semibold">
                              현재 관리자 {selectedCount}/{selectedMax}명
                              {isSelectedStoreFull ? ' (인원 마감)' : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleResetLookup}
                          className="text-[11px] font-bold text-stone-500 hover:text-stone-900 underline shrink-0"
                        >
                          다시 찾기
                        </button>
                      </div>
                      {isSelectedStoreFull ? (
                        <p className="text-[11px] text-rose-700 font-semibold">
                          허용 인원이 가득 찼습니다. 대표 사장님께 문의해주세요.
                        </p>
                      ) : (
                        <p className="text-[11px] text-stone-600">
                          이 농장의 대표 사장님 또는 운영자가 승인하면 함께 관리할 수 있습니다.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  신청자 이름 <span className="text-orange-600">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={requesterName}
                    onChange={(e) => setRequesterName(e.target.value)}
                    placeholder="홍길동"
                    required
                    className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-sm font-semibold text-stone-900 focus:bg-white focus:ring-2 focus:ring-stone-900"
                    id="access-request-name-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 mb-1">
                  휴대폰 번호 <span className="text-orange-600">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={requesterPhone}
                    onChange={(e) => setRequesterPhone(formatKoreanPhone(e.target.value))}
                    placeholder="010-1234-5678"
                    required
                    className="w-full pl-9 pr-3 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-sm font-mono font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-stone-900"
                    id="access-request-phone-input"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || (requestType === 'join_store' && (!selectedStore || isSelectedStoreFull))}
                className={`w-full py-3 text-white font-black text-sm rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-50 ${
                  requestType === 'new_store'
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-stone-900 hover:bg-black'
                }`}
                id="submit-access-request-btn"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? '요청 접수 중...'
                    : requestType === 'new_store'
                    ? '신규 농장 개설 요청 보내기'
                    : '기존 농장 합류 요청 보내기'}
                </span>
              </button>
            </form>
          )}

          {/* Customer alternative */}
          <div className="pt-3 border-t border-stone-200 text-center space-y-2">
            <p className="text-[11px] text-stone-500">상품을 주문하러 오신 고객이신가요?</p>
            <button
              type="button"
              onClick={onGoCustomerView}
              className="w-full py-2 px-3 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-bold rounded-xl border border-orange-200 transition flex items-center justify-center gap-1.5"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-orange-600" />
              <span>고객 주문서로 이동</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
