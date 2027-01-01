/**
 * Platform operator / super-admin configuration.
 * Only this verified Kakao numeric user ID can open /admin and manage all stores/approvals.
 */
export const SUPER_ADMIN_KAKAO_ID = '5080914486';
export const DEFAULT_MAX_MANAGERS = 2;

export function normalizeKakaoId(id: unknown): string {
  return id != null ? String(id).trim() : '';
}

export function isSuperAdmin(kakaoId: unknown): boolean {
  const clean = normalizeKakaoId(kakaoId);
  return clean !== '' && clean === SUPER_ADMIN_KAKAO_ID;
}

export function formatKoreanPhone(input: string): string {
  const digits = input.replace(/[^0-9]/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length === 10 && digits.startsWith('02')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
}

export function isValidKoreanPhone(input: string): boolean {
  const digits = input.replace(/[^0-9]/g, '');
  return digits.length >= 10 && digits.length <= 11 && digits.startsWith('0');
}
