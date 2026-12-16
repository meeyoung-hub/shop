import test from 'node:test';
import assert from 'node:assert/strict';
import { saveCart, loadCart, STORAGE_KEY } from '../storage.js';

const products = [
  { id: 'P01', name: '머그컵', price: 12000 },
  { id: 'P02', name: '에코백', price: 18000 },
  { id: 'P03', name: '노트', price: 5000 },
];

function fakeStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.get(String(key)) ?? null;
    },
    setItem(key, value) {
      values.set(String(key), String(value));
    },
  };
}

test('저장한 장바구니를 그대로 복원', () => {
  const storage = fakeStorage();
  const cart = [{ productId: 'P01', quantity: 2 }];
  saveCart(storage, cart);
  assert.deepEqual(loadCart(storage, products), { cart, warning: null });
});

test('저장값이 없으면 빈 장바구니', () => {
  assert.deepEqual(loadCart(fakeStorage(), products), { cart: [], warning: null });
});

test('깨진 JSON은 빈 장바구니로 복구', () => {
  const storage = fakeStorage();
  storage.setItem(STORAGE_KEY, '[{"productId":');
  assert.deepEqual(loadCart(storage, products), {
    cart: [],
    warning: '저장된 장바구니를 읽지 못해 비웠습니다.',
  });
});

test('배열이 아니면 빈 장바구니로 복구', () => {
  const storage = fakeStorage();
  storage.setItem(STORAGE_KEY, '{"total":1}');
  assert.deepEqual(loadCart(storage, products), {
    cart: [],
    warning: '저장된 장바구니 형식이 달라 비웠습니다.',
  });
});

test('없는 상품 ID와 잘못된 수량만 빼고 복원', () => {
  const storage = fakeStorage();
  saveCart(storage, [
    { productId: 'P01', quantity: 2 },
    { productId: 'P99', quantity: 1 },
    { productId: 'P02', quantity: -5 },
  ]);
  assert.deepEqual(loadCart(storage, products), {
    cart: [{ productId: 'P01', quantity: 2 }],
    warning: '일부 항목이 올바르지 않아 제외했습니다.',
  });
});
