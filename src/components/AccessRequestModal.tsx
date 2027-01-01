import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { KakaoUser } from '../services/kakaoService';
import { AccessRequest, Store } from '../types';
import {
  formatKoreanPhone,
  isValidKoreanPhone,
  normalizeKakaoId,
} from '../constants/admin';
import { submitAccessRequestInFirestore } from '../services/firestoreService';

interface AccessRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  kakaoUser: KakaoUser | null;
  stores: Store[];
  defaultStore: Store | null;
  existingRequest: AccessRequest | null;
  onRequestSubmitted: (req: AccessRequest) => void;
  onRefreshStatus: () => Promise<void>;
  onGoCustomerView: () => void;
}

export const AccessRequestModal: React.FC<AccessRequestModalProps> = ({
  isOpen,
  onClose,
  kakaoUser,
  stores,
  defaultStore,
  existingRequest,
  onRequestSubmitted,
  onRefreshStatus,
  onGoCustomerView,
}) => {
  const [selectedStoreId, setSelectedStoreId] = useState<string>(defaultStore?.id || stores[0]?.id || '');
  const [requesterName, setRequesterName] = useState<string>(kakaoUser?.nickname || '');
  const [requesterPhone, setRequesterPhone] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [forceResubmitForm, setForceResubmitForm] = useState(false);

  useEffect(() => {
    if (defaultStore?.id) {
      setSelectedStoreId(defaultStore.id);
    } else if (stores[0]?.id) {
      setSelectedStoreId(stores[0].id);
    }
  }, [defaultStore?.id, stores]);

  useEffect(() => {
    if (kakaoUser?.nickname && !requesterName) {
      setRequesterName(kakaoUser.nickname);
    }
  }, [kakaoUser?.nickname, requesterName]);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setInfoMsg(null);
      setForceResubmitForm(false);
    }
  }, [isOpen]);

  if (!isOpen || !kakaoUser) return null;

  const targetStore = stores.find((s) => s.id === selectedStoreId) || defaultStore || stores[0];
  const currentStatus = !forceResubmitForm ? existingRequest?.status : undefined;
  const cleanKakaoId = normalizeKakaoId(kakaoUser.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!targetStore) {
      setErrorMsg('승인 요청할 상점을 선택해주세요.');
      return;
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
        storeId: targetStore.id,
        storeName: targetStore.name,
        kakaoUserId: cleanKakaoId,
        kakaoNickname: kakaoUser.nickname,
        kakaoProfileImage: kakaoUser.profileImage,
        requesterName: requesterName.trim(),
        requesterPhone: formatKoreanPhone(requesterPhone),
        role: 'staff',
      });
      setForceResubmitForm(false);
      onRequestSubmitted(created);
      setInfoMsg('승인 요청이 정상 접수되었습니다.');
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="w-full max-w-md bg-white rounded-3xl border border-stone-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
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
              : '관리자 승인 요청'}
          </h3>
          <p className="text-xs text-stone-300 mt-0.5">
            보안코드 공유를 막기 위해 승인된 카카오 계정만 접속할 수 있습니다.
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
                <div className="flex items-center gap-1.5 font-black text-amber-900">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span>승인 확인 중</span>
                </div>
                <div className="space-y-1 pt-1 border-t border-amber-200/70">
                  <div className="flex justify-between">
                    <span className="text-stone-500">요청 상점</span>
                    <span className="font-bold text-stone-900">{existingRequest.storeName}</span>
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
                  운영자 또는 대표 사장님이 승인하면 이후부터는 카카오 로그인만으로 바로 접속됩니다.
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
                상점 또는 전화번호 다시 입력하기
              </button>
            </div>
          )}

          {/* REJECTED / REVOKED STATE */}
          {(currentStatus === 'rejected' || currentStatus === 'revoked') && existingRequest && (
            <div className="space-y-3">
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-1.5 text-xs text-rose-900">
                <div className="flex items-center gap-1.5 font-black">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>
                    {currentStatus === 'rejected'
                      ? `${existingRequest.storeName} 승인 요청이 거절되었습니다.`
                      : `${existingRequest.storeName} 관리자 권한이 해제되었습니다.`}
                  </span>
                </div>
                <p className="text-[11px] text-rose-700 leading-relaxed">
                  이용 권한이 필요하시면 대표 사장님이나 서비스 운영자에게 문의하신 뒤 다시 요청해주세요.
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
              {stores.length > 1 && (
                <div>
                  <label className="block text-xs font-bold text-stone-700 mb-1">
                    접속 요청할 상점
                  </label>
                  <select
                    value={selectedStoreId}
                    onChange={(e) => setSelectedStoreId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-stone-50 border border-stone-300 rounded-xl text-sm font-bold text-stone-900 focus:bg-white focus:ring-2 focus:ring-stone-900"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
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
                <p className="text-[11px] text-stone-500 mt-1">
                  전화번호는 신청자 본인 확인용이며, 실제 입장은 운영자·대표 사장님 승인 후 열립니다.
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 bg-stone-900 hover:bg-black active:scale-[0.99] text-white font-black text-sm rounded-xl transition flex items-center justify-center gap-2 disabled:opacity-60"
                id="submit-access-request-btn"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>{isSubmitting ? '요청 접수 중...' : '승인 요청 보내기'}</span>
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
