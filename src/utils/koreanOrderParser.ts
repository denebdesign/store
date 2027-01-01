import { Order } from '../types';

export type ProductMatchStatus = 'exact' | 'normalized' | 'suggested' | 'unmatched';

export interface StoreProductLite {
  id: string;
  name: string;
  price: number;
  unit?: string;
}

export interface ExtractedOrderInfo {
  customerName: string;
  phone: string;
  address: string;
  detailAddress: string;
  deliveryRequest: string;
  productId?: string;
  productName: string;
  extractedProductText?: string;
  productMatchStatus: ProductMatchStatus;
  suggestedProductIds?: string[];
  hasMultipleProductsHint?: boolean;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalAmount: number;
  matchedFromHistory?: {
    source: 'name' | 'phone';
    previousOrder: Order;
  };
}

// Words that frequently appear in greetings, orders, but are NOT names or product names
const NON_NAME_WORDS = new Set([
  '안녕하세요', '안녕하세', '안녕하십니까', '안녕',
  '감사합니다', '고맙습니다', '수고하세요', '수고많으십니다',
  '주문합니다', '주문요', '주문할게요', '주문부탁드려요', '주문드립니다', '주문',
  '배송부탁드려요', '배송해주세요', '보내주세요', '부탁드려요', '부탁합니다', '배송',
  '입금완료', '입금했습니다', '입금자', '입금',
  '택배', '박스', '상자', '전화번호', '연락처', '주소', '성함', '이름', '받는분',
  '오늘', '내일', '얼마인가요', '계좌번호', '농장', '직거래', '수량', '총', '각',
]);

const KOREAN_NUMBER_MAP: Record<string, number> = {
  한: 1,
  하나: 1,
  두: 2,
  둘: 2,
  세: 3,
  셋: 3,
  네: 4,
  넷: 4,
  다섯: 5,
  여섯: 6,
};

const UNIT_PATTERN = '박스|상자|개|세트|kg|키로|킬로그램|킬로|봉|포대|망';

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/킬로그램|키로|킬로/g, 'kg')
    .replace(/상자/g, '박스')
    .replace(/개입/g, '개')
    .replace(/[^가-힣a-z0-9]/g, '');
}

function normalizeUnit(rawUnit: string): string {
  const u = rawUnit.toLowerCase();
  if (u === '상자') return '박스';
  if (u === '키로' || u === '킬로' || u === '킬로그램') return 'kg';
  return u;
}

function extractProductKeywords(productName: string): string[] {
  // Split into meaningful Korean/alphanumeric tokens excluding pure size/unit tokens
  const rawTokens = productName
    .replace(/[()[\]{}.,/~+_-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const keywords: string[] = [];
  for (const token of rawTokens) {
    if (/^\d+(?:kg|g|키로|킬로|박스|상자|개|봉|포대|망|세트|입|호|과)?$/i.test(token)) continue;
    if (token.length >= 2) {
      keywords.push(normalizeForMatch(token));
    }
  }
  return Array.from(new Set(keywords.filter((k) => k.length >= 2)));
}

/**
 * Rule-based Korean SMS/Kakao message parser for farm orders.
 * Never silently substitutes storeProducts[0] or a dummy price when unmatched.
 */
export function parseKoreanOrderText(
  text: string,
  existingOrders: Order[] = [],
  storeProducts: StoreProductLite[] = []
): ExtractedOrderInfo {
  if (!text || !text.trim()) {
    return {
      customerName: '',
      phone: '',
      address: '',
      detailAddress: '',
      deliveryRequest: '',
      productName: '',
      productMatchStatus: 'unmatched',
      quantity: 1,
      unit: '박스',
      unitPrice: 0,
      totalAmount: 0,
    };
  }

  const rawText = text.trim();
  const normalizedText = normalizeForMatch(rawText);
  const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);

  // 1. Phone Extraction (010-xxxx-xxxx, 010xxxxxxxx, etc.)
  let phone = '';
  const phoneMatch = rawText.match(/01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/);
  if (phoneMatch) {
    phone = phoneMatch[0].replace(/[^0-9]/g, '').replace(/(\d{3})(\d{3,4})(\d{4})/, '$1-$2-$3');
  }

  // 2. Quantity & Unit Extraction (numeric + simple Korean counters like 두박스)
  let quantity = 1;
  let unit = '박스';
  const qtyRegex = new RegExp(`(\\d+)\\s*(${UNIT_PATTERN})`, 'i');
  const korQtyRegex = new RegExp(`(한|두|세|네|다섯|여섯)\\s*(${UNIT_PATTERN})`, 'i');
  const qtyMatch = rawText.match(qtyRegex) || rawText.match(/수량\s*[:：]?\s*(\d+)/i);
  if (qtyMatch) {
    quantity = parseInt(qtyMatch[1], 10) || 1;
    if (qtyMatch[2]) {
      unit = normalizeUnit(qtyMatch[2]);
    }
  } else {
    const korMatch = rawText.match(korQtyRegex);
    if (korMatch) {
      quantity = KOREAN_NUMBER_MAP[korMatch[1]] || 1;
      unit = normalizeUnit(korMatch[2]);
    }
  }

  // Detect whether multiple quantity+unit expressions appear (multi-item order hint)
  const allQtyMatches = rawText.match(new RegExp(`(\\d+|한|두|세|네|다섯|여섯)\\s*(${UNIT_PATTERN})`, 'gi')) || [];
  const hasMultipleProductsHint = allQtyMatches.length >= 2;

  // 3. Product Extraction & Strict Store Product Matching (longest name first)
  const sortedProducts = [...storeProducts]
    .filter((p) => p.name && p.name.trim())
    .sort((a, b) => b.name.length - a.name.length);

  let matchedProduct: StoreProductLite | undefined;
  let productMatchStatus: ProductMatchStatus = 'unmatched';
  let suggestedProductIds: string[] = [];

  // A. Exact substring match against store products
  for (const prod of sortedProducts) {
    if (rawText.includes(prod.name.trim())) {
      matchedProduct = prod;
      productMatchStatus = 'exact';
      break;
    }
  }

  // B. Normalized substring match (ignores spaces, 키로↔kg, 상자↔박스, punctuation)
  if (!matchedProduct) {
    for (const prod of sortedProducts) {
      const normProd = normalizeForMatch(prod.name);
      if (normProd.length >= 2 && normalizedText.includes(normProd)) {
        matchedProduct = prod;
        productMatchStatus = 'normalized';
        break;
      }
    }
  }

  // Extract raw product phrase mentioned by customer (for warning display or exact comparison)
  let extractedProductText = '';
  const prodQtyRegex = new RegExp(`([가-힣a-zA-Z0-9]+)\\s*(?:\\d+|한|두|세|네|다섯|여섯)\\s*(?:${UNIT_PATTERN})`, 'i');
  const prodQtyMatch = rawText.match(prodQtyRegex);
  if (prodQtyMatch) {
    const candidate = prodQtyMatch[1].trim();
    if (!NON_NAME_WORDS.has(candidate) && candidate.length >= 1 && candidate.length <= 12) {
      extractedProductText = prodQtyMatch[0].trim();
    }
  }

  if (!extractedProductText) {
    const COMMON_PRODUCE = [
      '노지감귤', '타이벡감귤', '감귤', '귤', '황금향', '레드향', '천혜향', '한라봉', '카라향',
      '샤인머스캣', '사과', '배', '포도', '복숭아', '자두', '딸기', '수박', '참외', '토마토',
      '제주당근', '흙당근', '당근', '당근즙', '감자', '고구마', '마늘', '양파', '대파', '양배추',
      '브로콜리', '쌀', '현미', '잡곡', '꿀', '참기름', '들기름', '고춧가루', '배추', '무',
    ];
    for (const item of COMMON_PRODUCE) {
      if (rawText.includes(item)) {
        extractedProductText = item;
        break;
      }
    }
  }

  // C. Partial keyword suggestion (only offers candidates; does NOT auto-confirm price/product)
  if (!matchedProduct) {
    const candidateIds: string[] = [];
    for (const prod of sortedProducts) {
      const keywords = extractProductKeywords(prod.name);
      if (keywords.some((kw) => normalizedText.includes(kw))) {
        candidateIds.push(prod.id);
      }
    }
    if (candidateIds.length > 0) {
      suggestedProductIds = Array.from(new Set(candidateIds));
      productMatchStatus = 'suggested';
    }
  }

  // If the customer wrote a size/weight that is part of the matched product name
  // (e.g. "당근 5kg" where product is "제주당근 5kg" and qty is 1), avoid setting qty=5 boxes.
  if (matchedProduct) {
    const prodNorm = normalizeForMatch(matchedProduct.name);
    const qtyTokenNorm = qtyMatch ? normalizeForMatch(qtyMatch[0]) : '';
    const isWeightPartOfName = Boolean(qtyTokenNorm && prodNorm.includes(qtyTokenNorm));
    if (isWeightPartOfName) {
      // Check if there is a separate order count after the product name or weight (e.g. "당근 5kg 2박스")
      const afterProdRegex = new RegExp(`${qtyMatch![0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(\\d+)\\s*(${UNIT_PATTERN})?`, 'i');
      const afterMatch = rawText.match(afterProdRegex);
      if (afterMatch && afterMatch[1]) {
        quantity = parseInt(afterMatch[1], 10) || 1;
        if (afterMatch[2]) {
          unit = normalizeUnit(afterMatch[2]);
        } else {
          unit = matchedProduct.unit || unit;
        }
      } else {
        quantity = 1;
        unit = matchedProduct.unit || '박스';
      }
    } else if (matchedProduct.unit) {
      unit = matchedProduct.unit;
    }
  }

  const productId = matchedProduct?.id;
  const productName = matchedProduct?.name || '';
  const unitPrice = matchedProduct ? matchedProduct.price : 0;

  // 4. Korean Customer Name or Business/Shop Name Extraction
  let customerName = '';

  // A. Explicit labels: 이름: 홍길동, 성함: 홍길동, 받는분: 홍길동, 주문자: 홍길동
  const explicitNameMatch = rawText.match(/(?:이름|성함|수령인|받는\s*분|주문자)\s*[:：]\s*([가-힣a-zA-Z0-9\s]{2,15})/);
  if (explicitNameMatch) {
    customerName = explicitNameMatch[1].trim();
  }

  // B. Pattern: "~입니다" or "OO입니다"
  if (!customerName) {
    const imnidaMatch = rawText.match(/([가-힣a-zA-Z0-9\s]{2,16})\s*(?:입니다|이에용|예요|입니당)/);
    if (imnidaMatch) {
      let candidate = imnidaMatch[1].trim();
      candidate = candidate
        .replace(/^(안녕하세요|안녕하세|안녕하십니까|수고하세요|수고많으십니다)\s*/g, '')
        .replace(/^[~～\s\-_,]+/g, '')
        .trim();
      if (candidate && !NON_NAME_WORDS.has(candidate)) {
        customerName = candidate;
      }
    }
  }

  // C. Line-by-line first token analysis
  if (!customerName) {
    const avoidProduct = normalizeForMatch(productName || extractedProductText);
    for (const line of lines) {
      const tokens = line.split(/[\s~～,:]+/).map((t) => t.trim()).filter(Boolean);
      for (const token of tokens) {
        if (NON_NAME_WORDS.has(token)) continue;
        const normToken = normalizeForMatch(token);
        if (avoidProduct && normToken && (normToken === avoidProduct || avoidProduct.includes(normToken) || normToken.includes(avoidProduct))) {
          continue;
        }
        if (token.match(/\d/)) continue;
        if (token.length >= 2 && token.length <= 10) {
          customerName = token;
          break;
        }
      }
      if (customerName) break;
    }
  }

  // 5. Address Extraction
  let address = '';
  let detailAddress = '';

  const koreanAddressRegex = /([가-힣]+(?:특별자치도|특별시|광역시|도|시|군|구)\s+[가-힣0-9\s-]+(?:읍|면|동|리|로|길)\s*[\d-]+(?:\s*번지)?)/;
  const addressMatch = rawText.match(koreanAddressRegex);
  if (addressMatch) {
    address = addressMatch[1].trim();
    const afterAddress = rawText.slice(rawText.indexOf(address) + address.length).trim();
    const detailCandidate = afterAddress.split('\n')[0]?.trim();
    if (detailCandidate && !detailCandidate.includes('010') && detailCandidate.length < 30) {
      detailAddress = detailCandidate;
    }
  } else {
    const addrLine = lines.find((l) =>
      /(?:도\s|시\s|군\s|구\s|읍|면|동|리|로\s?\d|길\s?\d|아파트|호|층)/.test(l) &&
      !l.includes('010') &&
      !l.includes('배송부탁') &&
      !l.includes('박스')
    );
    if (addrLine) {
      address = addrLine.replace(/(?:주소|배송지)\s*[:：]?/, '').trim();
    }
  }

  // 6. Delivery Request Extraction
  let deliveryRequest = '';
  const reqMatch = rawText.match(/(?:요청사항|배송요청|메모|요청)\s*[:：]\s*([^\n]+)/);
  if (reqMatch) {
    deliveryRequest = reqMatch[1].trim();
  } else if (rawText.includes('경비실')) {
    deliveryRequest = '부재 시 경비실에 맡겨주세요.';
  } else if (rawText.includes('문 앞') || rawText.includes('문앞')) {
    deliveryRequest = '부재 시 문 앞에 놓아주세요.';
  }

  // 7. Historical Customer Matching
  let matchedFromHistory: ExtractedOrderInfo['matchedFromHistory'] = undefined;

  if (existingOrders && existingOrders.length > 0) {
    let matchedOrder: Order | undefined;

    if (phone) {
      const cleanPhone = phone.replace(/[^0-9]/g, '');
      matchedOrder = existingOrders.find((o) => o.phone.replace(/[^0-9]/g, '') === cleanPhone);
      if (matchedOrder) {
        matchedFromHistory = { source: 'phone', previousOrder: matchedOrder };
      }
    }

    if (!matchedOrder && customerName) {
      const cleanTargetName = customerName.replace(/\s+/g, '').toLowerCase();
      matchedOrder = existingOrders.find((o) => {
        const oName = (o.customerName || '').replace(/\s+/g, '').toLowerCase();
        return oName && (oName === cleanTargetName || oName.includes(cleanTargetName) || cleanTargetName.includes(oName));
      });
      if (matchedOrder) {
        matchedFromHistory = { source: 'name', previousOrder: matchedOrder };
      }
    }

    if (matchedOrder) {
      if (!phone && matchedOrder.phone) {
        phone = matchedOrder.phone;
      }
      if (!address && matchedOrder.address) {
        address = matchedOrder.address;
        detailAddress = matchedOrder.detailAddress || '';
      }
      if (!deliveryRequest && matchedOrder.deliveryRequest) {
        deliveryRequest = matchedOrder.deliveryRequest;
      }
    }
  }

  const totalAmount = unitPrice * quantity;

  return {
    customerName: customerName || '',
    phone: phone || '',
    address: address || '',
    detailAddress: detailAddress || '',
    deliveryRequest: deliveryRequest || (address ? '배송 전 연락 바랍니다.' : ''),
    productId,
    productName,
    extractedProductText: extractedProductText || undefined,
    productMatchStatus,
    suggestedProductIds: suggestedProductIds.length > 0 ? suggestedProductIds : undefined,
    hasMultipleProductsHint,
    quantity,
    unit,
    unitPrice,
    totalAmount,
    matchedFromHistory,
  };
}
