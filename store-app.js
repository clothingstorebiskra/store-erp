const STORE_SUPABASE_URL = "https://cwbagygiqkoybwqncfkv.supabase.co";
const STORE_SUPABASE_KEY = "sb_publishable_NzXQIAZLut_2aYoYBkRrDg_JcVgwXKl";

let allProducts = [];
let selectedProduct = null;
let previewedProduct = null;

function formatPriceDZD(val) {
  return `${Math.round(Number(val || 0)).toLocaleString("ar-DZ")} دج`;
}

function escapeHTML(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(message) {
  const toast = document.getElementById("toast-msg");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4500);
}

async function storeRequest(table, { method = "GET", query = "", body = null } = {}) {
  const url = `${STORE_SUPABASE_URL}/rest/v1/${table}${query ? "?" + query : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      apikey: STORE_SUPABASE_KEY,
      Authorization: `Bearer ${STORE_SUPABASE_KEY}`,
      "Content-Type": "application/json",
      Prefer: method === "POST" ? "return=representation" : ""
    },
    body: body ? JSON.stringify(body) : null
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
  }

  if (!res.ok) {
    throw new Error((data && (data.message || data.error)) || `HTTP ${res.status}`);
  }
  return data;
}

async function fetchStoreProducts() {
  const statusEl = document.getElementById("products-status");
  try {
    const data = await storeRequest("products", { query: "select=*&order=id.desc" });
    allProducts = Array.isArray(data) ? data : [];
    renderStoreProducts();
  } catch (err) {
    console.error("Error fetching products:", err);
    if (statusEl) statusEl.textContent = "حدث خطأ أثناء تحميل المنتجات: " + err.message;
  }
}

function renderStoreProducts() {
  const statusEl = document.getElementById("products-status");
  const gridEl = document.getElementById("products-grid");
  const searchVal = (document.getElementById("search-input")?.value || "").trim().toLowerCase();
  const stockFilter = document.getElementById("stock-filter")?.value || "all";

  if (!gridEl) return;

  const filtered = allProducts.filter((item) => {
    const matchesSearch = !searchVal || (item.name || "").toLowerCase().includes(searchVal);
    const qty = Number(item.stock_qty || 0);
    const matchesStock = stockFilter === "all" || qty > 0;
    return matchesSearch && matchesStock;
  });

  if (filtered.length === 0) {
    gridEl.innerHTML = "";
    if (statusEl) {
      statusEl.classList.remove("hidden");
      statusEl.textContent = allProducts.length === 0
        ? "لا توجد قطع مضافة في المتجر حالياً — أضف أول قطعة من لوحة الإدارة وستظهر هنا فوراً."
        : "لا توجد قطع مطابقة لبحثك حالياً.";
    }
    return;
  }

  if (statusEl) statusEl.classList.add("hidden");

  gridEl.innerHTML = filtered
    .map((p) => {
      const qty = Number(p.stock_qty || 0);
      const inStock = qty > 0;
      const imgHTML = p.image_url
        ? `<img src="${escapeHTML(p.image_url)}" alt="${escapeHTML(p.name)}" loading="lazy" />`
        : `<div class="no-img-placeholder">صورة القطعة</div>`;

      return `
        <article class="product-card">
          <div class="product-img-wrap" onclick="openPreviewModal(${p.id})" title="اضغط لتكبير الصورة">
            ${imgHTML}
            <span class="stock-badge ${inStock ? "in-stock" : "out-stock"}">
              ${inStock ? `متوفر (${qty})` : "نفدت الكمية"}
            </span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${escapeHTML(p.name)}</h3>
            <div class="product-price-row">
              <span class="price-tag">${formatPriceDZD(p.price)}</span>
              <span class="qty-hint">${inStock ? "جاهز للتسليم" : "غير متوفر حالياً"}</span>
            </div>
            <button
              type="button"
              class="order-trigger-btn"
              ${inStock ? "" : "disabled"}
              onclick="openOrderModal(${p.id})"
            >
              ${inStock ? "اطلب أو احجز للمعاينة" : "نفدت الكمية"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

window.openPreviewModal = function (productId) {
  const product = allProducts.find((item) => item.id === productId);
  if (!product) return;

  previewedProduct = product;
  const qty = Number(product.stock_qty || 0);
  const inStock = qty > 0;

  const imgBox = document.getElementById("preview-img-box");
  imgBox.innerHTML = product.image_url
    ? `<img src="${escapeHTML(product.image_url)}" alt="${escapeHTML(product.name)}" />`
    : `<div class="no-img-placeholder" style="height:260px;">لا توجد صورة لهذه القطعة</div>`;

  const stockTag = document.getElementById("preview-stock-tag");
  stockTag.textContent = inStock ? `متوفر في المخزون (${qty})` : "نفدت الكمية";

  document.getElementById("preview-title").textContent = product.name;
  document.getElementById("preview-price").textContent = formatPriceDZD(product.price);

  const orderBtn = document.getElementById("preview-order-btn");
  orderBtn.disabled = !inStock;
  orderBtn.textContent = inStock ? "اطلب أو احجز للمعاينة" : "نفدت الكمية حالياً";

  document.getElementById("preview-modal").classList.remove("hidden");
};

function closePreviewModal() {
  document.getElementById("preview-modal")?.classList.add("hidden");
  previewedProduct = null;
}

window.openOrderModal = function (productId) {
  const product = allProducts.find((item) => item.id === productId);
  if (!product) return;

  closePreviewModal();
  selectedProduct = product;
  document.getElementById("modal-product-title").textContent = product.name;
  document.getElementById("modal-product-price").textContent = formatPriceDZD(product.price);
  document.getElementById("order-modal").classList.remove("hidden");
};

function closeOrderModal() {
  document.getElementById("order-modal")?.classList.add("hidden");
  selectedProduct = null;
}

function initStoreEvents() {
  document.getElementById("search-input")?.addEventListener("input", renderStoreProducts);
  document.getElementById("stock-filter")?.addEventListener("change", renderStoreProducts);

  document.getElementById("close-preview")?.addEventListener("click", closePreviewModal);
  document.getElementById("preview-backdrop")?.addEventListener("click", closePreviewModal);
  document.getElementById("preview-order-btn")?.addEventListener("click", () => {
    if (previewedProduct) {
      window.openOrderModal(previewedProduct.id);
    }
  });

  document.getElementById("close-modal")?.addEventListener("click", closeOrderModal);
  document.getElementById("modal-backdrop")?.addEventListener("click", closeOrderModal);

  document.getElementById("order-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!selectedProduct) return;

    const submitBtn = document.getElementById("submit-order-btn");
    const name = document.getElementById("customer-name").value.trim();
    const phone = document.getElementById("customer-phone").value.trim();
    const orderType = document.getElementById("order-type").value;
    const notes = document.getElementById("customer-notes").value.trim();

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "جاري إرسال طلبك...";
    }

    try {
      await storeRequest("orders", {
        method: "POST",
        body: {
          product_id: selectedProduct.id,
          product_name: selectedProduct.name,
          customer_name: name,
          customer_phone: phone,
          order_type: orderType,
          notes: notes || "-",
          status: "جديد"
        }
      });

      e.target.reset();
      closeOrderModal();
      showToast("تم إرسال طلبك بنجاح! سيتواصل معك فريق المتجر قريباً.");
    } catch (err) {
      alert("تعذر إرسال الطلب: " + err.message);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "تأكيد وإرسال الطلب الآن";
      }
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initStoreEvents();
  fetchStoreProducts();
});
