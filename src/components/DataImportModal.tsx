import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Order } from '../types';
import {
  FileSpreadsheet, MessageSquare, X,
  AlertCircle, Plus, UserCheck, AlertTriangle, CheckCircle2, Sparkles
} from 'lucide-react';
import { parseKoreanOrderText, ExtractedOrderInfo } from '../utils/koreanOrderParser';

interface DataImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CUSTOM_PRODUCT_VALUE = '__custom__';

export const DataImportModal: React.FC<DataImportModalProps> = ({ isOpen, onClose }) => {
  const { currentStore, importOrders, currentStoreOrders } = useStore();
  const [activeTab, setActiveTab] = useState<'text' | 'csv'>('text');

  // Text parser state
  const [rawText, setRawText] = useState('');
  const [editableOrder, setEditableOrder] = useState<ExtractedOrderInfo | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [allowCustomProduct, setAllowCustomProduct] = useState(false);
  const [isManualTotal, setIsManualTotal] = useState(false);
  const [parsingError, setParsingError] = useState('');
  const [formNotice, setFormNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setFormNotice(null);
      setParsingError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const storeProducts = currentStore.products || [];

  const handleApplySample = (sample: string) => {
    setRawText(sample);
    processText(sample);
  };

  const processText = (text: string) => {
    setParsingError('');
    setFormNotice(null);
    setAllowCustomProduct(false);
    setIsManualTotal(false);

    if (!text.trim()) {
      setEditableOrder(null);
      setSelectedProductId('');
      return;
    }

    try {
      const extracted = parseKoreanOrderText(text, currentStoreOrders, storeProducts);
      setEditableOrder(extracted);
      setSelectedProductId(extracted.productId || '');
    } catch (err) {
      console.error(err);
      setParsingError('텍스트 형식을 분석하는 중 오류가 발생했습니다.');
    }
  };

  const handleSelectProduct = (value: string) => {
    if (!editableOrder) return;
    setFormNotice(null);
    setIsManualTotal(false);

    if (value === CUSTOM_PRODUCT_VALUE) {
      setSelectedProductId(CUSTOM_PRODUCT_VALUE);
      setAllowCustomProduct(false);
      setEditableOrder({
        ...editableOrder,
        productId: undefined,
        productName: editableOrder.extractedProductText || editableOrder.productName || '',
        unitPrice: 0,
        totalAmount: 0,
        productMatchStatus: 'unmatched',
      });
      return;
    }

    if (!value) {
      setSelectedProductId('');
      setAllowCustomProduct(false);
      setEditableOrder({
        ...editableOrder,
        productId: undefined,
        productName: '',
        unitPrice: 0,
        totalAmount: 0,
      });
      return;
    }

    const prod = storeProducts.find((p) => p.id === value);
    if (!prod) return;

    setSelectedProductId(prod.id);
    setAllowCustomProduct(false);
    const qty = Math.max(1, editableOrder.quantity);
    setEditableOrder({
      ...editableOrder,
      productId: prod.id,
      productName: prod.name,
      unit: prod.unit || editableOrder.unit || '박스',
      unitPrice: prod.price,
      totalAmount: prod.price * qty,
      productMatchStatus: 'exact',
    });
  };

  // CSV / Sample File Import Handler
  const handleImportSampleCSV = () => {
    const defaultProduct = storeProducts[0] || {
      id: 'p-1',
      name: '대표 상품',
      price: 30000,
      unit: '박스',
    };

    const nextNumber = currentStoreOrders.length > 0 ? Math.max(...currentStoreOrders.map((o) => o.orderNumber)) + 1 : 1001;

    const sampleOrders: Order[] = [
      {
        id: `ord-ext-${Date.now()}-1`,
        orderNumber: nextNumber,
        storeId: currentStore.id,
        createdAt: new Date().toISOString(),
        customerName: '이영희',
        phone: '010-3344-5566',
        address: '경기도 성남시 분당구 판교역로 166',
        detailAddress: '카카오아지트 8층',
        deliveryRequest: '부재 시 경비실에 맡겨주세요',
        items: [
          {
            productId: defaultProduct.id,
            productName: defaultProduct.name,
            price: defaultProduct.price,
            unit: defaultProduct.unit,
            quantity: 2,
          },
        ],
        totalAmount: defaultProduct.price * 2,
        totalUnits: 2,
        status: 'new',
      },
      {
        id: `ord-ext-${Date.now()}-2`,
        orderNumber: nextNumber + 1,
        storeId: currentStore.id,
        createdAt: new Date(Date.now() - 3600000).toISOString(),
        customerName: '박찬호',
        phone: '010-7788-9900',
        address: '대전광역시 유성구 대학로 291',
        detailAddress: '공학동 201호',
        deliveryRequest: '도착 전 문자 부탁드립니다',
        items: [
          {
            productId: defaultProduct.id,
            productName: defaultProduct.name,
            price: defaultProduct.price,
            unit: defaultProduct.unit,
            quantity: 1,
          },
        ],
        totalAmount: defaultProduct.price * 1,
        totalUnits: 1,
        status: 'new',
      },
      {
        id: `ord-ext-${Date.now()}-3`,
        orderNumber: nextNumber + 2,
        storeId: currentStore.id,
        createdAt: new Date(Date.now() - 7200000).toISOString(),
        customerName: '정미경',
        phone: '010-4455-6677',
        address: '부산광역시 해운대구 마린시티2로 33',
        detailAddress: '102동 1502호',
        deliveryRequest: '문 앞 배송 부탁드립니다',
        items: [
          {
            productId: defaultProduct.id,
            productName: defaultProduct.name,
            price: defaultProduct.price,
            unit: defaultProduct.unit,
            quantity: 3,
          },
        ],
        totalAmount: defaultProduct.price * 3,
        totalUnits: 3,
        status: 'new',
      },
    ];

    importOrders(sampleOrders);
    setFormNotice({ type: 'success', text: '샘플 엑셀 주문 3건이 장부에 등록되었습니다.' });
  };

  const selectedStoreProduct = storeProducts.find((p) => p.id === selectedProductId);
  const isCustomMode = selectedProductId === CUSTOM_PRODUCT_VALUE;
  const isProductConfirmed = Boolean(
    selectedStoreProduct || (isCustomMode && allowCustomProduct && editableOrder?.productName.trim() && (editableOrder?.unitPrice || 0) > 0)
  );
  const suggestedProducts = (editableOrder?.suggestedProductIds || [])
    .map((id) => storeProducts.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  // Register parsed order
  const handleRegisterParsedOrder = () => {
    if (!editableOrder) return;
    setFormNotice(null);

    if (!editableOrder.customerName.trim()) {
      setFormNotice({ type: 'error', text: '받는 분 성함(또는 상호명)을 입력해주세요.' });
      return;
    }

    if (!selectedStoreProduct && !isCustomMode) {
      setFormNotice({
        type: 'error',
        text: '상점 판매 상품을 선택하거나 미등록 상품 직접 입력을 선택해주세요.',
      });
      return;
    }

    if (isCustomMode) {
      if (!editableOrder.productName.trim()) {
        setFormNotice({ type: 'error', text: '미등록 상품명을 입력해주세요.' });
        return;
      }
      if (!editableOrder.unitPrice || editableOrder.unitPrice <= 0) {
        setFormNotice({ type: 'error', text: '미등록 상품의 단가를 0원보다 크게 입력해주세요.' });
        return;
      }
      if (!allowCustomProduct) {
        setFormNotice({ type: 'error', text: '미등록 상품 직접 등록 확인에 체크해주세요.' });
        return;
      }
    }

    const nextNumber = currentStoreOrders.length > 0 ? Math.max(...currentStoreOrders.map((o) => o.orderNumber)) + 1 : 1001;
    const quantity = Math.max(1, editableOrder.quantity);
    const productId = selectedStoreProduct ? selectedStoreProduct.id : `prod-custom-${Date.now()}`;
    const productName = selectedStoreProduct ? selectedStoreProduct.name : editableOrder.productName.trim();
    const unitPrice = selectedStoreProduct ? selectedStoreProduct.price : editableOrder.unitPrice;
    const unit = selectedStoreProduct ? (selectedStoreProduct.unit || editableOrder.unit || '박스') : (editableOrder.unit || '박스');
    const finalTotal = isManualTotal && editableOrder.totalAmount > 0 ? editableOrder.totalAmount : unitPrice * quantity;

    const fullOrder: Order = {
      id: `ord-text-${Date.now()}`,
      orderNumber: nextNumber,
      storeId: currentStore.id,
      createdAt: new Date().toISOString(),
      customerName: editableOrder.customerName.trim(),
      phone: editableOrder.phone.trim() || '010-0000-0000',
      address: editableOrder.address.trim() || '주소 미기재 (단골 고객 확인 필요)',
      detailAddress: editableOrder.detailAddress.trim(),
      deliveryRequest: editableOrder.deliveryRequest.trim() || '배송 전 연락 바랍니다.',
      items: [
        {
          productId,
          productName,
          price: unitPrice,
          unit,
          quantity,
        },
      ],
      totalAmount: finalTotal,
      totalUnits: quantity,
      status: 'new',
    };

    importOrders([fullOrder]);
    setRawText('');
    setEditableOrder(null);
    setSelectedProductId('');
    setAllowCustomProduct(false);
    setIsManualTotal(false);
    setFormNotice({ type: 'success', text: `[${fullOrder.customerName}]님 주문이 장부에 등록되었습니다.` });
  };

  const sampleOrderPhrase = storeProducts[0]?.name
    ? `${storeProducts[0].name} 2${storeProducts[0].unit || '박스'}`
    : '감귤 2박스';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-2.5 sm:p-4 animate-in fade-in duration-150 overflow-y-auto">
      <div className="fixed inset-0" onClick={onClose} />

      <div
        className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] border border-stone-200 animate-in zoom-in-95 duration-200 my-auto"
        id="data-import-modal"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 bg-gradient-to-r from-stone-900 via-stone-850 to-stone-800 text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 bg-orange-600/30 border border-orange-500/40 rounded-xl text-orange-400 shrink-0">
              <MessageSquare className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-lg font-black leading-tight truncate">
                문자/카톡 주문 스마트 등록
              </h3>
              <p className="text-[11px] text-stone-300 truncate">
                문자를 붙여넣고 상품·금액을 확인한 뒤 장부에 등록합니다
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-white hover:bg-stone-700/60 rounded-xl transition shrink-0"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection - Guaranteed 1 line on iPhone 12 mini (375px) */}
        <div className="flex border-b border-stone-200 bg-stone-50 px-2.5 sm:px-4 pt-2 gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('text');
              setFormNotice(null);
            }}
            className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-xs font-black whitespace-nowrap rounded-t-xl transition border-t-2 border-x ${
              activeTab === 'text'
                ? 'bg-white text-stone-900 border-t-orange-500 border-stone-200 shadow-xs'
                : 'text-stone-500 border-transparent hover:text-stone-800'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 text-orange-500 shrink-0" />
            <span>문자/카톡 등록</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('csv');
              setFormNotice(null);
            }}
            className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 sm:py-2.5 text-[11px] sm:text-xs font-black whitespace-nowrap rounded-t-xl transition border-t-2 border-x ${
              activeTab === 'csv'
                ? 'bg-white text-stone-900 border-t-orange-500 border-stone-200 shadow-xs'
                : 'text-stone-500 border-transparent hover:text-stone-800'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>엑셀/CSV 등록</span>
          </button>
        </div>

        {/* Inline feedback notice */}
        {(formNotice || parsingError) && (
          <div className="px-4 sm:px-5 pt-3 shrink-0">
            <div
              className={`p-3 rounded-xl border text-xs font-bold flex items-start gap-2 ${
                parsingError || formNotice?.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {parsingError || formNotice?.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <span>{parsingError || formNotice?.text}</span>
            </div>
          </div>
        )}

        {/* Tab 1: Smart Text Parser */}
        {activeTab === 'text' && (
          <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto flex-1">
            {/* Quick Helper Samples */}
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-black text-stone-700 truncate">
                받으신 문자/카톡 내용 붙여넣기
              </label>
              <button
                type="button"
                onClick={() => handleApplySample(`안녕하세요~함덕 라플라주입니다~${sampleOrderPhrase} 배송부탁드려요`)}
                className="text-[11px] font-bold text-orange-600 hover:text-orange-700 bg-orange-50 px-2 py-1 rounded-lg border border-orange-200 whitespace-nowrap shrink-0"
              >
                예시 넣기
              </button>
            </div>

            {/* Input Text Area */}
            <div className="relative">
              <textarea
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  processText(e.target.value);
                }}
                placeholder={`예: 안녕하세요~함덕 라플라주입니다~${sampleOrderPhrase} 배송부탁드려요\n또는: 김철수 010-1234-5678 제주시 애월읍 애월로 10`}
                rows={3}
                className="w-full p-3 bg-stone-50 border border-stone-300 rounded-2xl text-xs font-medium focus:bg-white focus:ring-2 focus:ring-orange-500 focus:outline-none transition leading-relaxed placeholder:text-stone-400"
                id="raw-order-text-input"
              />
              {rawText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawText('');
                    setEditableOrder(null);
                    setSelectedProductId('');
                    setAllowCustomProduct(false);
                    setFormNotice(null);
                  }}
                  className="absolute right-2.5 top-2.5 p-1 text-stone-400 hover:text-stone-700 bg-stone-200/60 rounded-full"
                  aria-label="입력 지우기"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Parsed & Editable Preview Card */}
            {editableOrder && (
              <div
                className={`rounded-2xl p-3.5 sm:p-4 space-y-3 border-2 shadow-sm ${
                  selectedStoreProduct || (isCustomMode && isProductConfirmed)
                    ? 'bg-emerald-50/40 border-emerald-300'
                    : 'bg-rose-50/50 border-rose-300'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b border-stone-200/80">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        selectedStoreProduct
                          ? 'bg-emerald-500'
                          : isCustomMode && isProductConfirmed
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-xs font-black text-stone-900 whitespace-nowrap">
                      주문 정보 추출 결과
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap border ${
                        selectedStoreProduct
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : isCustomMode && isProductConfirmed
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-rose-100 text-rose-800 border-rose-300'
                      }`}
                    >
                      {selectedStoreProduct
                        ? '판매 상품 일치'
                        : isCustomMode && isProductConfirmed
                        ? '미등록 직접 확인됨'
                        : '상품 확인 필요'}
                    </span>
                  </div>

                  {editableOrder.matchedFromHistory && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1 whitespace-nowrap">
                      <UserCheck className="w-3 h-3 text-emerald-700 shrink-0" />
                      <span>단골 주소 연동</span>
                    </span>
                  )}
                </div>

                {/* Unmatched / Ambiguous Product Warning */}
                {!selectedStoreProduct && !isCustomMode && (
                  <div className="bg-rose-100/80 border border-rose-300 rounded-xl p-2.5 text-[11px] text-rose-900 space-y-2">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-black">
                          등록 상품과 자동 일치하지 않았습니다. 상품을 직접 선택해주세요.
                        </p>
                        {editableOrder.extractedProductText ? (
                          <p className="text-rose-800">
                            손님 문자 표기: <strong className="underline">{editableOrder.extractedProductText}</strong>
                          </p>
                        ) : (
                          <p className="text-rose-800">
                            문자에서 정확한 상품명을 찾지 못했습니다. 임의 가격으로 저장하지 않도록 비워두었습니다.
                          </p>
                        )}
                      </div>
                    </div>

                    {suggestedProducts.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-rose-200/80">
                        <p className="text-[10px] font-bold text-rose-800">혹시 아래 상품인가요? (클릭해서 선택)</p>
                        <div className="flex flex-wrap gap-1.5">
                          {suggestedProducts.map((sp) => (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => handleSelectProduct(sp.id)}
                              className="px-2.5 py-1 bg-white hover:bg-emerald-50 border border-rose-300 hover:border-emerald-400 rounded-lg text-[11px] font-bold text-stone-900 transition"
                            >
                              {sp.name} ({sp.price.toLocaleString()}원)
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-item hint */}
                {editableOrder.hasMultipleProductsHint && (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl px-2.5 py-2 text-[11px] text-amber-900 flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>문자에 여러 수량/품목이 보입니다. 현재는 1개 품목만 추출되니 등록 전 내용을 꼭 확인해주세요.</span>
                  </div>
                )}

                {/* Editable Fields Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {/* Customer Name */}
                  <div className="bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500">
                    <label className="text-[10px] text-stone-500 font-bold block mb-0.5">
                      받는 분 (성함/상호명) *
                    </label>
                    <input
                      type="text"
                      value={editableOrder.customerName}
                      onChange={(e) =>
                        setEditableOrder({ ...editableOrder, customerName: e.target.value })
                      }
                      placeholder="성함 또는 상호명"
                      className="w-full font-black text-stone-900 text-xs focus:outline-none bg-transparent"
                    />
                  </div>

                  {/* Phone */}
                  <div className="bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500">
                    <label className="text-[10px] text-stone-500 font-bold block mb-0.5">
                      전화번호 {editableOrder.phone ? '' : '(직접 입력 가능)'}
                    </label>
                    <input
                      type="text"
                      value={editableOrder.phone}
                      onChange={(e) =>
                        setEditableOrder({ ...editableOrder, phone: e.target.value })
                      }
                      placeholder="010-0000-0000"
                      className="w-full font-bold text-stone-900 text-xs focus:outline-none bg-transparent"
                    />
                  </div>

                  {/* Delivery Address */}
                  <div className="sm:col-span-2 bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <label className="text-[10px] text-stone-500 font-bold block shrink-0">
                        배송지 주소
                      </label>
                      {!editableOrder.address && (
                        <span className="text-[10px] text-amber-700 font-bold flex items-center gap-1 truncate">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>주소가 비어 있습니다</span>
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={editableOrder.address}
                      onChange={(e) =>
                        setEditableOrder({ ...editableOrder, address: e.target.value })
                      }
                      placeholder="기존 단골 주소 또는 주소를 입력해주세요"
                      className="w-full font-bold text-stone-900 text-xs focus:outline-none bg-transparent"
                    />
                  </div>

                  {/* Product Dropdown (Strictly bound to currentStore.products) */}
                  <div className="sm:col-span-2 bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500 space-y-2">
                    <label className="text-[10px] text-stone-500 font-bold block">
                      주문 상품 선택 (손님 화면 판매 상품) *
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => handleSelectProduct(e.target.value)}
                      className={`w-full font-black text-xs rounded-lg border px-2.5 py-2 focus:outline-none bg-stone-50 ${
                        selectedStoreProduct
                          ? 'border-emerald-300 text-stone-900'
                          : isCustomMode
                          ? 'border-amber-300 text-stone-900'
                          : 'border-rose-400 text-rose-800'
                      }`}
                      id="parsed-order-product-select"
                    >
                      <option value="">-- 판매 상품을 선택해주세요 --</option>
                      {storeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.price.toLocaleString()}원 / {p.unit || '박스'}
                        </option>
                      ))}
                      <option value={CUSTOM_PRODUCT_VALUE}>직접 입력 (미등록 상품)</option>
                    </select>

                    {isCustomMode && (
                      <div className="pt-2 border-t border-stone-200 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[10px] text-stone-500 font-bold block mb-0.5">
                              미등록 상품명 *
                            </label>
                            <input
                              type="text"
                              value={editableOrder.productName}
                              onChange={(e) =>
                                setEditableOrder({ ...editableOrder, productName: e.target.value })
                              }
                              placeholder="예: 선물용 혼합세트"
                              className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg text-xs font-bold focus:outline-none focus:border-amber-500"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-stone-500 font-bold block mb-0.5">
                              1개 단가 (원) *
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={editableOrder.unitPrice || ''}
                              onChange={(e) => {
                                const price = parseInt(e.target.value, 10) || 0;
                                const qty = Math.max(1, editableOrder.quantity);
                                setEditableOrder({
                                  ...editableOrder,
                                  unitPrice: price,
                                  totalAmount: isManualTotal ? editableOrder.totalAmount : price * qty,
                                });
                              }}
                              placeholder="정가 직접 입력"
                              className="w-full px-2.5 py-1.5 border border-stone-300 rounded-lg text-xs font-bold focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        </div>
                        <label className="flex items-start gap-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={allowCustomProduct}
                            onChange={(e) => setAllowCustomProduct(e.target.checked)}
                            className="mt-0.5 accent-amber-600"
                          />
                          <span>판매 목록에 없는 상품임을 확인했고, 상품명과 단가를 직접 입력했습니다.</span>
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Quantity */}
                  <div className="bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500">
                    <label className="text-[10px] text-stone-500 font-bold block mb-0.5">
                      수량
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        value={editableOrder.quantity}
                        onChange={(e) => {
                          const q = Math.max(1, parseInt(e.target.value, 10) || 1);
                          setEditableOrder({
                            ...editableOrder,
                            quantity: q,
                            totalAmount: isManualTotal ? editableOrder.totalAmount : editableOrder.unitPrice * q,
                          });
                        }}
                        className="w-16 font-black text-stone-900 text-xs focus:outline-none bg-transparent border-b border-stone-300 text-center"
                      />
                      <span className="text-xs font-bold text-stone-600">
                        {selectedStoreProduct?.unit || editableOrder.unit}
                      </span>
                    </div>
                  </div>

                  {/* Total Amount */}
                  <div className="bg-white p-2.5 rounded-xl border border-stone-200 focus-within:border-orange-500">
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="text-[10px] text-stone-500 font-bold">
                        결제 예정 금액
                      </label>
                      {isManualTotal && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsManualTotal(false);
                            setEditableOrder({
                              ...editableOrder,
                              totalAmount: editableOrder.unitPrice * Math.max(1, editableOrder.quantity),
                            });
                          }}
                          className="text-[10px] text-orange-600 font-bold hover:underline"
                        >
                          자동계산
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="1000"
                        value={editableOrder.totalAmount}
                        onChange={(e) => {
                          const amt = parseInt(e.target.value, 10) || 0;
                          setIsManualTotal(true);
                          setEditableOrder({ ...editableOrder, totalAmount: amt });
                        }}
                        className={`w-full font-black text-xs focus:outline-none bg-transparent border-b text-right ${
                          editableOrder.totalAmount > 0
                            ? 'text-orange-600 border-orange-300'
                            : 'text-rose-600 border-rose-300'
                        }`}
                      />
                      <span className="text-xs font-black text-stone-700 shrink-0">원</span>
                    </div>
                  </div>
                </div>

                {/* Action Button */}
                <button
                  type="button"
                  onClick={handleRegisterParsedOrder}
                  disabled={!isProductConfirmed || !editableOrder.customerName.trim()}
                  className={`w-full py-3 text-xs sm:text-sm font-black rounded-xl shadow-md transition flex items-center justify-center gap-2 ${
                    isProductConfirmed && editableOrder.customerName.trim()
                      ? 'bg-stone-900 hover:bg-stone-800 active:scale-[0.99] text-white cursor-pointer'
                      : 'bg-stone-300 text-stone-500 cursor-not-allowed'
                  }`}
                  id="submit-parsed-order-btn"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>
                    {isProductConfirmed
                      ? '확인한 주문을 장부에 등록하기'
                      : '상품을 먼저 선택·확인해주세요'}
                  </span>
                </button>
              </div>
            )}

            {/* Concise Guide */}
            <div className="text-[11px] text-stone-600 bg-stone-100/80 p-3 rounded-2xl border border-stone-200 leading-relaxed space-y-1">
              <p className="font-bold text-stone-800">안전 등록 안내</p>
              <ul className="list-disc list-inside text-stone-600 space-y-0.5 text-[10.5px]">
                <li>띄어쓰기·단위(<code>키로↔kg</code>, <code>상자↔박스</code>, <code>두박스</code>)가 달라도 상점 상품과 맞춰봅니다.</li>
                <li>오타나 미등록 상품은 경고 표시와 함께 금액을 0원으로 비워 오배송·오입력을 막습니다.</li>
                <li>이전 주문 고객은 전화번호·성함으로 기존 주소를 자동 연결합니다.</li>
              </ul>
            </div>
          </div>
        )}

        {/* Tab 2: Excel / CSV Batch Import */}
        {activeTab === 'csv' && (
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
            <div className="border-2 border-dashed border-stone-300 hover:border-orange-500 rounded-3xl p-5 sm:p-6 text-center space-y-3 bg-stone-50 transition cursor-pointer">
              <div className="w-12 h-12 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center mx-auto">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-black text-stone-900">
                  기존 엑셀(.xlsx) 또는 CSV 파일을 올려주세요
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  스마트스토어, 쿠팡, 기존 엑셀 장부의 주문 내역을 한 번에 가져옵니다
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleImportSampleCSV}
                  className="px-4 py-2.5 bg-stone-900 hover:bg-stone-800 active:scale-95 text-white text-xs font-black rounded-xl shadow-xs transition inline-flex items-center gap-2"
                  id="import-sample-csv-btn"
                >
                  <Sparkles className="w-4 h-4 text-yellow-400" />
                  <span>[체험하기] 샘플 주문 3건 불러오기</span>
                </button>
              </div>
            </div>

            {/* Excel column guide */}
            <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 text-xs space-y-2">
              <p className="font-bold text-stone-700">지원하는 엑셀 컬럼 형식:</p>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">받는분(성함)</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">전화번호</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">배송주소</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">상세주소</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">상품명</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">수량</span>
                <span className="px-2 py-1 bg-white border border-stone-200 rounded-md">배송요청</span>
              </div>
              <p className="text-[11px] text-stone-400">
                * 열 순서가 달라도 제목행(받는분, 주소 등)을 자동 인식하여 정상 병합됩니다.
              </p>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-stone-50 border-t border-stone-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-stone-200 hover:bg-stone-300 text-stone-800 text-xs font-bold rounded-xl transition"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
