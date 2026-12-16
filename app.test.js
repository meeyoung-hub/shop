import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { filterProducts } from "./search.js";
import { MIN_QTY, MAX_QTY, addItem, setQuantity, removeItem, summarize } from "./cart.js";
import { saveCart, loadCart, STORAGE_KEY } from "./storage.js";

const source = await readFile(new URL("./app.js", import.meta.url), "utf8");
const importStatement = 'import { filterProducts } from "./search.js";';
const cartImport = 'import { MIN_QTY, MAX_QTY, addItem, setQuantity, removeItem, summarize } from "./cart.js";';
const storageImport = 'import { saveCart, loadCart } from "./storage.js";';
assert.ok(source.includes(importStatement));
assert.ok(source.includes(cartImport));
assert.ok(source.includes(storageImport));
const script = source.replace(importStatement, "").replace(cartImport, "").replace(storageImport, "");

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.textContent = "";
    this.value = "";
    this.listeners = {};
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }

  setAttribute(name, value) {
    this[name] = value;
  }

  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }

  dispatch(type) {
    for (const listener of this.listeners[type] ?? []) {
      listener();
    }
  }

  set innerHTML(value) {
    throw new Error("innerHTML must not be used");
  }
}

function fakeStorage(initial = null) {
  let value = initial;
  const writes = [];
  return {
    writes,
    getItem(key) {
      assert.equal(key, STORAGE_KEY);
      return value;
    },
    setItem(key, next) {
      assert.equal(key, STORAGE_KEY);
      writes.push(next);
      value = next;
    },
  };
}

async function render(fetch, onStart = () => {}, localStorage = fakeStorage()) {
  const list = new Element("ul");
  const message = new Element("p");
  const count = new Element("p");
  const search = new Element("input");
  const reset = new Element("button");
  const cart = new Element("ul");
  const summary = new Element("p");
  summary.textContent = "장바구니가 비어 있습니다.";
  const errors = [];
  const document = {
    querySelector(selector) {
      return {
        "#products": list, "#message": message, "#count": count, "#search": search, "#reset": reset,
        "#cart": cart, "#summary": summary,
      }[selector];
    },
    createElement(tagName) {
      return new Element(tagName);
    },
  };
  const loading = runInNewContext(script, {
    document,
    fetch,
    filterProducts,
    MIN_QTY,
    MAX_QTY,
    addItem,
    setQuantity,
    removeItem,
    summarize,
    saveCart,
    loadCart,
    localStorage,
    RangeError,
    console: { error: (...args) => errors.push(args) },
  });
  onStart({ search, reset });
  await loading;
  return { list, message, search, reset, cart, summary, errors };
}

function response(data) {
  return async () => ({ ok: true, json: async () => data });
}

test("HTTP 오류에 상태 번호를 표시한다", async () => {
  const { list, message } = await render(async () => ({ ok: false, status: 404 }));
  assert.equal(message.textContent, "상품 데이터를 불러오지 못했습니다. (HTTP 404)");
  assert.equal(list.children.length, 0);
});

test("배열이 아닌 상품 데이터를 안내한다", async () => {
  const { message } = await render(response({ products: [] }));
  assert.equal(message.textContent, "상품 데이터 형식이 올바르지 않습니다.");
});

test("상품이 없거나 유효한 가격의 상품이 없으면 안내한다", async () => {
  for (const data of [[], [null, { price: -1 }, { price: 1.5 }, { price: "100" }]]) {
    const { list, message } = await render(response(data));
    assert.equal(message.textContent, "등록된 상품이 없습니다.");
    assert.equal(list.children.length, 0);
  }
});

test("유효한 가격의 상품만 표시하고 상품명이 있는 버튼을 만든다", async () => {
  const { list, message } = await render(response([
    { id: "P01", name: "머그컵", price: 12000 },
    { id: "other", name: "<상품>", price: 0 },
    { id: "bad", name: "잘못된 상품", price: -10 },
  ]));
  assert.equal(message.textContent, "");
  assert.equal(list.children.length, 2);
  const [first, second] = list.children;
  assert.equal(first.tagName, "li");
  assert.equal(first.children[1].children[1].textContent, "머그컵");
  assert.equal(first.children[1].children[2].textContent, "12,000원");
  assert.equal(first.children[1].children[3].textContent, "머그컵 담기");
  assert.equal(first.children[1].children[3].type, "button");
  assert.equal(second.children[1].children[1].textContent, "<상품>");
  assert.equal(second.children[1].children[2].textContent, "0원");
  assert.equal(second.children[1].children[3].textContent, "<상품> 담기");
});

test("네트워크와 JSON 읽기 오류를 안내하고 기록한다", async () => {
  for (const fetch of [
    async () => { throw new Error("network"); },
    async () => ({ ok: true, json: async () => { throw new Error("invalid JSON"); } }),
  ]) {
    const { message, errors } = await render(fetch);
    assert.equal(message.textContent, "상품 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    assert.equal(errors.length, 1);
  }
});

test("검색할 때마다 전체 상품에서 찾고 초기화하면 전체 목록을 복원한다", async () => {
  const products = Object.freeze([
    Object.freeze({ id: "P01", name: "Blue Mug", price: 100 }),
    Object.freeze({ id: "P02", name: "Red Mug", price: 200 }),
    Object.freeze({ id: "P03", name: "Notebook", price: 300 }),
    Object.freeze({ id: "P04", name: "Invalid Mug", price: -1 }),
    Object.freeze({ id: "P05", price: 0 }),
  ]);
  const { list, message, search, reset } = await render(response(products));
  assert.equal(list.children.length, 4);

  search.value = " blue ";
  search.dispatch("input");
  assert.equal(list.children.length, 1);
  assert.equal(list.children[0].children[1].children[1].textContent, "Blue Mug");

  search.value = "MUG";
  search.dispatch("input");
  assert.equal(list.children.length, 2);

  search.value = "없는 상품";
  search.dispatch("input");
  assert.equal(list.children.length, 0);
  assert.equal(message.textContent, "검색 결과가 없습니다. 검색 초기화를 눌러 전체 상품을 보세요.");

  reset.dispatch("click");
  assert.equal(search.value, "");
  assert.equal(message.textContent, "");
  assert.equal(list.children.length, 4);
  assert.equal(products.length, 5);
});

test("불러오는 동안 입력한 검색어를 상품 표시할 때 반영한다", async () => {
  const { list, message } = await render(
    response([{ name: "머그컵", price: 100 }, { name: "노트", price: 200 }]),
    ({ search }) => {
      search.value = "노트";
      search.dispatch("input");
    }
  );
  assert.equal(list.children.length, 1);
  assert.equal(list.children[0].children[1].children[1].textContent, "노트");
  assert.equal(message.textContent, "");
});

test("상품을 불러오지 못한 경우 초기화해도 오류 안내가 유지된다", async () => {
  const { message, search, reset } = await render(async () => ({ ok: false, status: 404 }));
  search.value = "검색어";
  reset.dispatch("click");
  assert.equal(search.value, "");
  assert.equal(message.textContent, "상품 데이터를 불러오지 못했습니다. (HTTP 404)");
});

test("담기, 수량 변경, 삭제로 장바구니를 표시한다", async () => {
  const { list, cart, summary } = await render(response([
    { id: "P01", name: "머그컵", price: 12000 },
    { id: "P02", name: "노트", price: 5000 },
  ]));
  assert.equal(summary.textContent, "장바구니가 비어 있습니다.");
  const mugButton = list.children[0].children[1].children[3];
  mugButton.dispatch("click");
  mugButton.dispatch("click");
  list.children[1].children[1].children[3].dispatch("click");
  assert.equal(cart.children.length, 2);
  assert.equal(summary.textContent, "소계 29,000원 · 배송비 3,000원 · 합계 32,000원");
  const [description, label, removeButton] = cart.children[0].children;
  assert.equal(description.textContent, "머그컵 12,000원");
  assert.equal(label.textContent, "머그컵 수량");
  assert.equal(label.children[0].type, "number");
  assert.equal(label.children[0].value, "2");
  assert.equal(removeButton.textContent, "머그컵 삭제");
  label.children[0].value = "99";
  label.children[0].dispatch("change");
  assert.equal(cart.children[0].children[1].children[0].value, "99");
  assert.equal(summary.textContent, "소계 1,193,000원 · 배송비 0원 · 합계 1,193,000원");
  cart.children[0].children[2].dispatch("click");
  assert.equal(cart.children.length, 1);
  assert.equal(cart.children[0].children[0].textContent, "노트 5,000원");
  cart.children[0].children[2].dispatch("click");
  assert.equal(cart.children.length, 0);
  assert.equal(summary.textContent, "장바구니가 비어 있습니다.");
});

test("잘못된 수량과 99개 초과는 안내하고 기존 수량을 유지한다", async () => {
  const { list, cart, message } = await render(response([
    { id: "P01", name: "머그컵", price: 12000 },
  ]));
  const button = list.children[0].children[1].children[3];
  button.dispatch("click");
  const quantity = cart.children[0].children[1].children[0];
  quantity.value = "-1";
  quantity.dispatch("change");
  assert.equal(message.textContent, "허용되지 않는 수량: -1 (1~99 사이의 정수만 입력할 수 있습니다)");
  assert.equal(cart.children[0].children[1].children[0].value, "1");
  const restored = cart.children[0].children[1].children[0];
  restored.value = "99";
  restored.dispatch("change");
  assert.equal(message.textContent, "");
  button.dispatch("click");
  assert.equal(message.textContent, "허용되지 않는 수량: 100 (1~99 사이의 정수만 입력할 수 있습니다)");
  assert.equal(cart.children[0].children[1].children[0].value, "99");
});

test("검색 결과가 없을 때 장바구니를 변경해도 검색 안내가 유지된다", async () => {
  const { list, cart, search, message } = await render(response([
    { id: "P01", name: "머그컵", price: 12000 },
  ]));
  list.children[0].children[1].children[3].dispatch("click");
  search.value = "우산";
  search.dispatch("input");
  cart.children[0].children[2].dispatch("click");
  assert.equal(message.textContent, "검색 결과가 없습니다. 검색 초기화를 눌러 전체 상품을 보세요.");
});

test("상품을 읽은 뒤 저장된 장바구니를 복원하고 제외된 항목을 안내한다", async () => {
  const storage = fakeStorage(JSON.stringify([
    { productId: "P01", quantity: 2 },
    { productId: "P02", quantity: 1 },
    { productId: "P01", quantity: 0 },
  ]));
  const { cart, summary, message } = await render(response([
    { id: "P01", name: "머그컵", price: 12000 },
    { id: "P02", name: "잘못된 상품", price: -1 },
  ]), () => {}, storage);
  assert.equal(cart.children.length, 1);
  assert.equal(cart.children[0].children[1].children[0].value, "2");
  assert.equal(summary.textContent, "소계 24,000원 · 배송비 3,000원 · 합계 27,000원");
  assert.equal(message.textContent, "일부 항목이 올바르지 않아 제외했습니다.");
  assert.equal(storage.writes.length, 0);
});

test("저장된 장바구니를 읽지 못하면 경고를 표시한다", async () => {
  const { cart, message } = await render(
    response([{ id: "P01", name: "머그컵", price: 12000 }]),
    () => {},
    fakeStorage("{")
  );
  assert.equal(cart.children.length, 0);
  assert.equal(message.textContent, "저장된 장바구니를 읽지 못해 비웠습니다.");
});

test("장바구니 변경에 성공한 경우에만 저장한다", async () => {
  const storage = fakeStorage();
  const { list, cart } = await render(
    response([{ id: "P01", name: "머그컵", price: 12000 }]),
    () => {},
    storage
  );
  list.children[0].children[1].children[3].dispatch("click");
  assert.equal(storage.writes.at(-1), JSON.stringify([{ productId: "P01", quantity: 1 }]));
  const quantity = cart.children[0].children[1].children[0];
  quantity.value = "0";
  quantity.dispatch("change");
  assert.equal(storage.writes.length, 1);
  cart.children[0].children[1].children[0].value = "2";
  cart.children[0].children[1].children[0].dispatch("change");
  assert.equal(storage.writes.at(-1), JSON.stringify([{ productId: "P01", quantity: 2 }]));
  cart.children[0].children[2].dispatch("click");
  assert.equal(storage.writes.at(-1), "[]");
});

test("저장에 실패하면 변경된 장바구니와 오류를 보여 준다", async () => {
  const storage = fakeStorage();
  storage.setItem = () => { throw new Error("storage unavailable"); };
  const { list, cart, message, errors } = await render(
    response([{ id: "P01", name: "머그컵", price: 12000 }]),
    () => {},
    storage
  );
  list.children[0].children[1].children[3].dispatch("click");
  assert.equal(cart.children.length, 1);
  assert.equal(message.textContent, "장바구니를 저장하지 못했습니다.");
  assert.equal(errors.length, 1);
});
