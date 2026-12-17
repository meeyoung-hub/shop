import { filterProducts } from "./search.js";
import { MIN_QTY, MAX_QTY, addItem, removeItem, summarize } from "./cart.js";
import { saveCart, loadCart } from "./storage.js";

const productList = document.querySelector("#products");
const message = document.querySelector("#message");
const count = document.querySelector("#count");
const searchInput = document.querySelector("#search");
const resetButton = document.querySelector("#reset");
const cartList = document.querySelector("#cart");
const summary = document.querySelector("#summary");
const state = { cart: [] };
const photos = {
  P01: { src: "images/mug_photo.png", alt: "파란색 머그컵" },
  P02: { src: "images/pouch_photo.png", alt: "노란색 지퍼 파우치" },
  P03: { src: "images/desk_scene.png", alt: "남색 노트" },
};
const priceFormatter = new Intl.NumberFormat("ko-KR");

resetButton.addEventListener("click", () => {
  searchInput.value = "";
});

async function loadProducts() {
  try {
    const response = await fetch("./products.json");
    if (!response.ok) {
      message.textContent = `상품 데이터를 불러오지 못했습니다. (HTTP ${response.status})`;
      return;
    }

    const products = await response.json();
    if (!Array.isArray(products)) {
      message.textContent = "상품 데이터 형식이 올바르지 않습니다.";
      return;
    }

    const validProducts = products.filter(
      (product) => product != null && Number.isInteger(product.price) && product.price >= 0
    );
    if (validProducts.length === 0) {
      message.textContent = "등록된 상품이 없습니다.";
      count.textContent = "상품 0개";
      return;
    }

    function renderCart() {
      const rows = state.cart.map((item) => {
        const product = validProducts.find((entry) => entry.id === item.productId);
        const row = document.createElement("li");
        const description = document.createElement("span");
        description.textContent = `${product.name} ${priceFormatter.format(product.price)}원`;

        const label = document.createElement("label");
        label.textContent = `${product.name} 수량`;
        const quantity = document.createElement("input");
        quantity.type = "number";
        quantity.min = String(MIN_QTY);
        quantity.max = String(MAX_QTY);
        quantity.step = "1";
        quantity.value = String(item.quantity);
        quantity.addEventListener("change", () => {
          update(() => {
            item.quantity = parseInt(quantity.value, 10);
            return state.cart;
          });
        });
        label.append(quantity);

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.textContent = `${product.name} 삭제`;
        removeButton.addEventListener("click", () => {
          update(() => removeItem(state.cart, item.productId));
        });
        row.append(description, label, removeButton);
        return row;
      });

      cartList.replaceChildren(...rows);
      if (rows.length === 0) {
        summary.textContent = "장바구니가 비어 있습니다.";
        return;
      }
      const { subtotal, shipping, payable } = summarize(state.cart, validProducts);
      summary.textContent = `소계 ${priceFormatter.format(subtotal)}원 · 배송비 ${priceFormatter.format(shipping)}원 · 합계 ${priceFormatter.format(payable)}원`;
    }

    function showSearchMessage(productsToRender) {
      message.textContent = productsToRender.length === 0
        ? "검색 결과가 없습니다. 검색 초기화를 눌러 전체 상품을 보세요."
        : "";
    }

    function update(change) {
      try {
        state.cart = change();
      } catch (error) {
        if (!(error instanceof RangeError)) {
          throw error;
        }
        message.textContent = `${error.message} (${MIN_QTY}~${MAX_QTY} 사이의 정수만 입력할 수 있습니다)`;
        renderCart();
        return;
      }
      showSearchMessage(filterProducts(validProducts, searchInput.value));
      renderCart();
      try {
        saveCart(localStorage, state.cart);
      } catch (error) {
        console.error("장바구니를 저장하지 못했습니다.", error);
        message.textContent = "장바구니를 저장하지 못했습니다.";
      }
    }

    function renderProducts(productsToRender) {
      const cards = productsToRender.map((product) => {
        const card = document.createElement("li");
        card.className = "product-card";

        const image = document.createElement("div");
        image.className = "product-image";

        const number = document.createElement("span");
        number.className = "product-number";
        number.textContent = product.id;

        image.append(number);
        const photo = Object.prototype.hasOwnProperty.call(photos, product.id) ? photos[product.id] : null;
        if (photo) {
          const picture = document.createElement("img");
          picture.className = "product-photo";
          picture.src = photo.src;
          picture.alt = photo.alt;
          image.append(picture);
        } else {
          const icon = document.createElement("span");
          icon.className = "product-icon";
          icon.textContent = "✳";
          icon.setAttribute("aria-hidden", "true");
          image.append(icon);
        }

        const detail = document.createElement("div");
        detail.className = "product-detail";
        const category = document.createElement("p");
        category.className = "product-category";
        category.textContent = "BARAM EVERYDAY";
        const name = document.createElement("h3");
        name.textContent = product.name;
        const price = document.createElement("p");
        price.className = "product-price";
        price.textContent = `${priceFormatter.format(product.price)}원`;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "product-button";
        button.textContent = `${product.name} 담기`;
        button.addEventListener("click", () => {
          update(() => addItem(state.cart, product.id));
        });
        detail.append(category, name, price, button);
        card.append(image, detail);
        return card;
      });

      productList.replaceChildren(...cards);
      count.textContent = `상품 ${productsToRender.length}개`;
      showSearchMessage(productsToRender);
    }

    function updateProducts() {
      renderProducts(filterProducts(validProducts, searchInput.value));
    }

    searchInput.addEventListener("input", updateProducts);
    resetButton.addEventListener("click", updateProducts);
    updateProducts();
    const { cart, warning } = loadCart(localStorage, validProducts);
    state.cart = cart;
    renderCart();
    if (warning) {
      message.textContent = warning;
    }
  } catch (error) {
    console.error("상품을 불러오는 중 오류가 발생했습니다.", error);
    message.textContent = "상품 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }
}

loadProducts();
