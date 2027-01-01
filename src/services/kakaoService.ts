export interface KakaoUser {
  id: string;
  nickname: string;
  email?: string;
  profileImage?: string;
}

const DEFAULT_KAKAO_JS_KEY = 'edef55657790eca6f8faa4f76b7beb10';

export const getKakaoJsKey = (): string => {
  return (import.meta as any).env?.VITE_KAKAO_JAVASCRIPT_KEY || DEFAULT_KAKAO_JS_KEY;
};

export const initKakaoSDK = (): boolean => {
  if (typeof window === 'undefined') return false;
  const kakao = (window as any).Kakao;
  if (!kakao) return false;
  if (!kakao.isInitialized()) {
    try {
      kakao.init(getKakaoJsKey());
    } catch (e) {
      console.warn('Kakao init err:', e);
    }
  }
  return kakao.isInitialized();
};

export const loginWithKakao = (): Promise<{ success: boolean; user?: KakaoUser; error?: string; errorCode?: string }> => {
  initKakaoSDK();
  const kakao = (window as any).Kakao;

  if (!kakao || !kakao.Auth || typeof kakao.Auth.login !== 'function') {
    return Promise.resolve({
      success: false,
      error: '카카오 SDK 인증 모듈 로딩 중입니다. 잠시 후 다시 시도해주세요.',
      errorCode: 'sdk_not_ready',
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const done = (payload: { success: boolean; user?: KakaoUser; error?: string; errorCode?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };

    // Generous safety timer (120s) so mobile users switching to KakaoTalk or typing credentials aren't cut off
    const timer = setTimeout(() => {
      done({
        success: false,
        errorCode: 'timeout',
        error: '로그인 응답 시간이 초과되었습니다. 팝업 차단이 켜져 있거나 로그인 창이 닫혔을 수 있습니다. 브라우저 설정에서 팝업 허용 후 다시 시도해주세요.',
      });
    }, 120000);

    try {
      kakao.Auth.login({
        persistAccessToken: true,
        success: () => {
          const fetchProfile = (retried = false) => {
            kakao.API.request({
              url: '/v2/user/me',
              success: (res: any) => {
                const realId = res?.id != null ? String(res.id).trim() : '';
                if (!realId) {
                  if (!retried) {
                    setTimeout(() => fetchProfile(true), 400);
                    return;
                  }
                  done({
                    success: false,
                    errorCode: 'missing_user_id',
                    error: '카카오 계정 ID를 확인하지 못했습니다. 다시 로그인해주세요.',
                  });
                  return;
                }
                const kakaoAccount = res.kakao_account || {};
                const profile = kakaoAccount.profile || {};
                done({
                  success: true,
                  user: {
                    id: realId,
                    nickname: profile.nickname || '사장님',
                    profileImage: profile.profile_image_url || '',
                    email: kakaoAccount.email || '',
                  },
                });
              },
              fail: (apiErr: any) => {
                console.warn('[Kakao] /v2/user/me fail:', apiErr);
                if (!retried) {
                  setTimeout(() => fetchProfile(true), 400);
                  return;
                }
                done({
                  success: false,
                  errorCode: 'profile_fetch_failed',
                  error: '카카오 사용자 정보를 불러오지 못했습니다. 네트워크 상태를 확인한 뒤 다시 로그인해주세요.',
                });
              },
            });
          };
          fetchProfile(false);
        },
        fail: (err: any) => {
          const code = err?.error || err?.code || '';
          const desc = err?.error_description || err?.msg || '';
          done({
            success: false,
            errorCode: String(code || 'auth_fail'),
            error: code || desc
              ? `카카오 로그인 실패 (${[code, desc].filter(Boolean).join(': ')})`
              : '카카오 로그인이 취소되었거나 실패했습니다.',
          });
        },
      });
    } catch (err: any) {
      done({
        success: false,
        errorCode: 'exception',
        error: err?.message || '카카오 로그인 창을 열 수 없습니다.',
      });
    }
  });
};

export const shareStoreToKakaoTalk = (
  store: { name: string; shortName: string; intro: string; emoji?: string },
  orderUrl: string
): boolean => {
  initKakaoSDK();
  const kakao = (window as any).Kakao;
  if (!kakao) return false;

  const shareFn = kakao.Share?.sendDefault || kakao.Link?.sendDefault;
  if (typeof shareFn !== 'function') return false;

  try {
    shareFn({
      objectType: 'feed',
      content: {
        title: `[${store.shortName}] 간편 주문서`,
        description: store.intro || '회원가입 없이 터치 몇 번으로 간편하게 주문하세요.',
        imageUrl: 'https://images.unsplash.com/photo-1610348725531-843dff563e2c?w=800&auto=format&fit=crop&q=80',
        link: {
          mobileWebUrl: orderUrl,
          webUrl: orderUrl,
        },
      },
      buttons: [
        {
          title: '주문서 작성하기',
          link: {
            mobileWebUrl: orderUrl,
            webUrl: orderUrl,
          },
        },
      ],
    });
    return true;
  } catch (err) {
    console.warn('[Kakao] Share failed:', err);
    return false;
  }
};

