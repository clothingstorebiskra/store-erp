const ADMIN_SUPABASE_URL = "https://cwbagygiqkoybwqncfkv.supabase.co";
const ADMIN_SUPABASE_KEY = "sb_publishable_NzXQIAZLut_2aYoYBkRrDg_JcVgwXKl";

const PASS_STORAGE_KEY = "store_erp_admin_password_v1";
const SESSION_AUTH_KEY = "store_erp_admin_unlocked_v1";
const DEFAULT_ADMIN_PASS = "1234";

let state = {
  products: [],
  orders: [],
  sales: [],
  expenses: [],
  zakat: []
};

let soundEnabled = false;
let audioCtx = null;
let lastOrderCount = 0;
let pollingStarted = false;

function getAdminPassword() {
  return localStorage.getItem(PASS_STORAGE_KEY) || DEFAULT_ADMIN_PASS;
}

function setAdminPassword(newPass) {
  localStorage.setItem(PASS_STORAGE_KEY, newPass);
}

function formatDZD(n) {
  return `${Math.round(Number(n || 0)).toLocaleString("ar-DZ")} دج`;
}

function escapeHtml(s) {
  return String(s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("admin-toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(window.__adminToast);
  window.__adminToast = setTimeout(() => el.classList.add("hidden"), 4200);
}

function unlockAdminUI() {
  sessionStorage.setItem(SESSION_AUTH_KEY, "1");
  document.getElementById("admin-lock-screen")?.classList.add("hidden");
  document.getElementById("admin-app")?.classList.remove("hidden");
  loadAllData();
  if (!pollingStarted) {
    pollingStarted = true;
    startOrderPolling();
  }
}

function lockAdminUI() {
  sessionStorage.removeItem(SESSION_AUTH_KEY);
  document.getElementById("admin-app")?.classList.add("hidden");
  document.getElementById("admin-lock-screen")?.classList.remove("hidden");
  const passInput = document.getElementById("login-password");
  if (passInput) {
    passInput.value = "";
    passInput.focus();
  }
}

function initAuthEvents() {
  document.getElementById("login-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const entered = document.getElementById("login-password").value;
    if (entered === getAdminPassword()) {
      unlockAdminUI();
      showToast("تم فتح لوحة الإدارة بنجاح.");
    } else {
      alert("كلمة السر غير صحيحة.");
    }
  });

  document.getElementById("lock-admin-btn")?.addEventListener("click", lockAdminUI);

  document.getElementById("password-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const currentPass = document.getElementById("current-pass").value;
    const newPass = document.getElementById("new-pass").value.trim();
    const confirmPass = document.getElementById("confirm-pass").value.trim();

    if (currentPass !== getAdminPassword()) {
      alert("كلمة السر الحالية غير صحيحة.");
      return;
    }
    if (newPass.length < 4) {
      alert("كلمة السر الجديدة يجب أن تكون 4 أحرف أو أرقام على الأقل.");
      return;
    }
    if (newPass !== confirmPass) {
      alert("تأكيد كلمة السر الجديدة غير متطابق.");
      return;
    }

    setAdminPassword(newPass);
    e.target.reset();
    showToast("تم تغيير كلمة السر بنجاح! استخدمها من الآن للدخول.");
  });
}

async function sbRequest(table, { method = "GET", query = "", body = null } = {}) {
  const url = `${ADMIN_SUPABASE_URL}/rest/v1/${table}${query ? "?" + query : ""}`;
  const headers = {
    apikey: ADMIN_SUPABASE_KEY,
    Authorization: `Bearer ${ADMIN_SUPABASE_KEY}`,
    "Content-Type": "application/json",
    Prefer: method === "POST" || method === "PATCH" ? "return=representation" : ""
  };

  const res = await fetch(url, {
    method,
    headers,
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
    const errMsg =
      (data && (data.message || data.error || data.hint)) ||
      (typeof data === "string" ? data : `HTTP ${res.status}`);
    throw new Error(errMsg);
  }

  return data;
}

function playOrderRing() {
  if (!soundEnabled) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const now = audioCtx.currentTime;
    [880, 1174.66, 880].forEach((freq, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.22, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.15);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.16);
    });
  } catch (e) {
    console.warn("Audio play skipped:", e);
  }
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  const btn = document.getElementById("sound-toggle-btn");
  if (soundEnabled) {
    playOrderRing();
    if (btn) btn.textContent = "🔊 صوت الرنين مفعّل";
    showToast("تم تفعيل صوت الرنين عند وصول طلبات جديدة.");
  } else {
    if (btn) btn.textContent = "🔔 تفعيل صوت الرنين";
    showToast("تم إيقاف صوت الرنين.");
  }
}

async function loadAllData(checkNewOrders = false) {
  try {
    const [products, orders, sales, expenses, zakat] = await Promise.all([
      sbRequest("products", { query: "select=*&order=id.desc" }),
      sbRequest("orders", { query: "select=*&order=id.desc" }),
      sbRequest("sales", { query: "select=*&order=id.desc" }),
      sbRequest("expenses", { query: "select=*&order=id.desc" }),
      sbRequest("zakat_records", { query: "select=*&order=id.desc" })
    ]);

    const prevCount = lastOrderCount;
    const nextOrders = Array.isArray(orders) ? orders : [];
    lastOrderCount = nextOrders.length;

    if (checkNewOrders && nextOrders.length > prevCount) {
      const newest = nextOrders[0];
      playOrderRing();
      showToast(`🔔 طلب جديد من ${newest?.customer_name || "زبون"} لقطعة: ${newest?.product_name || "قطعة"}`);
    }

    state.products = Array.isArray(products) ? products : [];
    state.orders = nextOrders;
    state.sales = Array.isArray(sales) ? sales : [];
    state.expenses = Array.isArray(expenses) ? expenses : [];
    state.zakat = Array.isArray(zakat) ? zakat : [];

    renderStats();
    renderOrders();
    renderProducts();
    renderPosOptions();
    renderSales();
    renderExpenses();
    renderZakat();
  } catch (err) {
    console.error("Load error:", err);
    showToast("تنبيه الاتصال: " + err.message);
  }
}

function renderStats() {
  const totalSales = state.sales.reduce((acc, r) => acc + Number(r.total_amount || 0), 0);
  const totalProfit = state.sales.reduce((acc, r) => acc + Number(r.net_profit || 0), 0);
  const totalExpenses = state.expenses.reduce((acc, r) => acc + Number(r.amount || 0), 0);
  const stockCostValue = state.products.reduce(
    (acc, p) => acc + Number(p.cost_price || 0) * Number(p.stock_qty || 0),
    0
  );
  const newOrdersCount = state.orders.filter((o) => o.status === "جديد").length;

  document.getElementById("stat-sales").textContent = formatDZD(totalSales);
  document.getElementById("stat-profit").textContent = formatDZD(totalProfit - totalExpenses);
  document.getElementById("stat-expenses").textContent = formatDZD(totalExpenses);
  document.getElementById("stat-stock-value").textContent = formatDZD(stockCostValue);
  document.getElementById("stat-new-orders").textContent = String(newOrdersCount);
  document.getElementById("tab-orders-count").textContent = String(newOrdersCount);
}

function renderOrders() {
  const tbody = document.getElementById("orders-tbody");
  if (!tbody) return;

  if (state.orders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#64748b;">لا توجد طلبات حتى الآن.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.orders
    .map((o) => {
      const pillClass =
        o.status === "جديد"
          ? "pill-new"
          : o.status === "ملغي"
          ? "pill-cancel"
          : "pill-done";

      return `
        <tr>
          <td>#${o.id}</td>
          <td><strong>${escapeHtml(o.customer_name)}</strong></td>
          <td>${escapeHtml(o.customer_phone)}</td>
          <td>${escapeHtml(o.product_name)}</td>
          <td>${escapeHtml(o.order_type || "توصيل")}</td>
          <td>${escapeHtml(o.notes || "-")}</td>
          <td><span class="pill ${pillClass}">${escapeHtml(o.status || "جديد")}</span></td>
          <td style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-ok btn-sm" onclick="completeOrder(${o.id})">تأكيد وبيع</button>
            <button type="button" class="btn btn-bad btn-sm" onclick="cancelOrder(${o.id})">إلغاء</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

window.completeOrder = async function (orderId) {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return;

  const prod = state.products.find((p) => p.id === order.product_id || p.name === order.product_name);
  const sellPrice = Number(prod?.price || 0);
  const costPrice = Number(prod?.cost_price || 0);

  await sbRequest("orders", {
    method: "PATCH",
    query: `id=eq.${orderId}`,
    body: { status: "تم التأكيد" }
  });

  if (prod) {
    const newQty = Math.max(0, Number(prod.stock_qty || 0) - 1);
    await sbRequest("products", {
      method: "PATCH",
      query: `id=eq.${prod.id}`,
      body: { stock_qty: newQty }
    });
    await sbRequest("sales", {
      method: "POST",
      body: {
        product_id: prod.id,
        product_name: prod.name,
        size: order.notes || "-",
        quantity: 1,
        cost_price: costPrice,
        sell_price: sellPrice,
        total_amount: sellPrice,
        net_profit: sellPrice - costPrice
      }
    });
  }

  showToast("تم تأكيد الطلب وتسجيل البيع وخصم المخزون.");
  await loadAllData();
};

window.cancelOrder = async function (orderId) {
  await sbRequest("orders", {
    method: "PATCH",
    query: `id=eq.${orderId}`,
    body: { status: "ملغي" }
  });
  showToast("تم إلغاء الطلب.");
  await loadAllData();
};

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 1500000) {
      reject(new Error("حجم الصورة كبير، اختر صورة أقل من 1.5 ميجابايت."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة."));
    reader.readAsDataURL(file);
  });
}

function renderProducts() {
  const tbody = document.getElementById("products-tbody");
  if (!tbody) return;

  if (state.products.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">لا توجد منتجات مضافة بعد.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.products
    .map((p) => {
      const thumb = p.image_url
        ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="thumb" />`
        : `<span style="color:#94a3b8;font-size:12px;">بدون صورة</span>`;

      return `
        <tr>
          <td>${thumb}</td>
          <td><strong>${escapeHtml(p.name)}</strong></td>
          <td>${formatDZD(p.cost_price)}</td>
          <td><strong>${formatDZD(p.price)}</strong></td>
          <td>${Number(p.stock_qty || 0)}</td>
          <td style="display:flex;gap:6px;">
            <button type="button" class="btn btn-primary btn-sm" onclick="startEditProduct(${p.id})">تعديل</button>
            <button type="button" class="btn btn-bad btn-sm" onclick="deleteProduct(${p.id})">حذف</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

window.startEditProduct = function (id) {
  const p = state.products.find((item) => item.id === id);
  if (!p) return;

  document.getElementById("edit-product-id").value = p.id;
  document.getElementById("prod-name").value = p.name;
  document.getElementById("prod-cost").value = p.cost_price;
  document.getElementById("prod-price").value = p.price;
  document.getElementById("prod-qty").value = p.stock_qty;
  document.getElementById("product-form-title").textContent = "تعديل بيانات القطعة";
  document.getElementById("save-product-btn").textContent = "حفظ التعديلات";
  document.getElementById("cancel-edit-btn").classList.remove("hidden");
};

function resetProductForm() {
  document.getElementById("product-form").reset();
  document.getElementById("edit-product-id").value = "";
  document.getElementById("product-form-title").textContent = "إضافة قطعة ملابس جديدة";
  document.getElementById("save-product-btn").textContent = "حفظ ونشر القطعة";
  document.getElementById("cancel-edit-btn").classList.add("hidden");
}

window.deleteProduct = async function (id) {
  if (!confirm("هل أنت متأكد من حذف هذه القطعة؟")) return;
  await sbRequest("products", { method: "DELETE", query: `id=eq.${id}` });
  showToast("تم حذف القطعة.");
  await loadAllData();
};

function renderPosOptions() {
  const sel = document.getElementById("pos-product");
  if (!sel) return;

  const available = state.products.filter((p) => Number(p.stock_qty || 0) > 0);
  if (available.length === 0) {
    sel.innerHTML = `<option value="">لا توجد قطع متوفرة في المخزون</option>`;
    return;
  }

  sel.innerHTML = available
    .map((p) => `<option value="${p.id}" data-price="${p.price}">${escapeHtml(p.name)} (متوفر: ${p.stock_qty})</option>`)
    .join("");

  const firstPrice = available[0]?.price ?? 0;
  document.getElementById("pos-price").value = firstPrice;
}

function renderSales() {
  const tbody = document.getElementById("sales-tbody");
  if (!tbody) return;

  if (state.sales.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;">لا توجد مبيعات مسجلة بعد.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.sales
    .map(
      (s) => `
      <tr>
        <td>${escapeHtml(s.product_name)}</td>
        <td>${escapeHtml(s.size || "-")}</td>
        <td>${s.quantity}</td>
        <td><strong>${formatDZD(s.total_amount)}</strong></td>
        <td style="color:#059669;font-weight:800;">${formatDZD(s.net_profit)}</td>
        <td>${new Date(s.created_at).toLocaleDateString("ar-DZ")}</td>
      </tr>
    `
    )
    .join("");
}

function renderExpenses() {
  const tbody = document.getElementById("expenses-tbody");
  if (!tbody) return;

  if (state.expenses.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748b;">لا توجد مصاريف مسجلة.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.expenses
    .map(
      (e) => `
      <tr>
        <td>${escapeHtml(e.title)}</td>
        <td>${escapeHtml(e.category || "عام")}</td>
        <td><strong>${formatDZD(e.amount)}</strong></td>
        <td>${new Date(e.created_at).toLocaleDateString("ar-DZ")}</td>
        <td><button type="button" class="btn btn-bad btn-sm" onclick="deleteExpense(${e.id})">حذف</button></td>
      </tr>
    `
    )
    .join("");
}

window.deleteExpense = async function (id) {
  await sbRequest("expenses", { method: "DELETE", query: `id=eq.${id}` });
  showToast("تم حذف المصروف.");
  await loadAllData();
};

function renderZakat() {
  const stockVal = state.products.reduce(
    (acc, p) => acc + Number(p.cost_price || 0) * Number(p.stock_qty || 0),
    0
  );
  const profitVal = state.sales.reduce((acc, s) => acc + Number(s.net_profit || 0), 0);
  const expVal = state.expenses.reduce((acc, e) => acc + Number(e.amount || 0), 0);
  const base = Math.max(0, stockVal + (profitVal - expVal));
  const due = base * 0.025;
  const paid = state.zakat.reduce((acc, z) => acc + Number(z.amount || 0), 0);

  document.getElementById("zakat-base").textContent = formatDZD(base);
  document.getElementById("zakat-due").textContent = formatDZD(due);
  document.getElementById("zakat-paid").textContent = formatDZD(paid);

  const tbody = document.getElementById("zakat-tbody");
  if (!tbody) return;

  if (state.zakat.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center;color:#64748b;">لم يتم تسجيل دفعات زكاة بعد.</td></tr>`;
    return;
  }

  tbody.innerHTML = state.zakat
    .map(
      (z) => `
      <tr>
        <td><strong>${formatDZD(z.amount)}</strong></td>
        <td>${escapeHtml(z.note || "-")}</td>
        <td>${new Date(z.created_at).toLocaleDateString("ar-DZ")}</td>
      </tr>
    `
    )
    .join("");
}

function startOrderPolling() {
  setInterval(() => {
    if (sessionStorage.getItem(SESSION_AUTH_KEY) === "1") {
      loadAllData(true);
    }
  }, 5000);
}

function initTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll("main > section.panel").forEach((sec) => {
        sec.id === `tab-${target}` ? sec.classList.remove("hidden") : sec.classList.add("hidden");
      });
    });
  });
}

function initForms() {
  document.getElementById("sound-toggle-btn")?.addEventListener("click", toggleSound);
  document.getElementById("cancel-edit-btn")?.addEventListener("click", resetProductForm);

  document.getElementById("pos-product")?.addEventListener("change", (e) => {
    const opt = e.target.selectedOptions[0];
    if (opt?.dataset.price) {
      document.getElementById("pos-price").value = opt.dataset.price;
    }
  });

  document.getElementById("product-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const btn = document.getElementById("save-product-btn");
    btn.disabled = true;

    try {
      const editId = document.getElementById("edit-product-id").value;
      const name = document.getElementById("prod-name").value.trim();
      const costPrice = Number(document.getElementById("prod-cost").value || 0);
      const price = Number(document.getElementById("prod-price").value || 0);
      const stockQty = Number(document.getElementById("prod-qty").value || 0);
      const fileInput = document.getElementById("prod-image");
      const file = fileInput?.files?.[0];

      let imageUrl = null;
      if (editId) {
        const oldProd = state.products.find((p) => String(p.id) === String(editId));
        imageUrl = oldProd?.image_url || null;
      }

      if (file) {
        imageUrl = await readImageAsDataUrl(file);
      }

      if (editId) {
        await sbRequest("products", {
          method: "PATCH",
          query: `id=eq.${editId}`,
          body: { name, cost_price: costPrice, price, stock_qty: stockQty, image_url: imageUrl }
        });
        showToast("تم تحديث القطعة بنجاح.");
      } else {
        await sbRequest("products", {
          method: "POST",
          body: { name, cost_price: costPrice, price, stock_qty: stockQty, image_url: imageUrl }
        });
        showToast("تمت إضافة القطعة ونشرها في المتجر بنجاح!");
      }

      resetProductForm();
      await loadAllData();
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("pos-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const prodId = Number(document.getElementById("pos-product").value);
    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return;

    const qty = Math.max(1, Number(document.getElementById("pos-qty").value || 1));
    if (qty > Number(prod.stock_qty || 0)) {
      alert("الكمية المطلوبة أكبر من المتوفر في المخزون.");
      return;
    }

    const sellPrice = Number(document.getElementById("pos-price").value || prod.price || 0);
    const costPrice = Number(prod.cost_price || 0);
    const size = document.getElementById("pos-size").value.trim() || "-";
    const totalAmount = sellPrice * qty;
    const netProfit = (sellPrice - costPrice) * qty;

    try {
      await sbRequest("sales", {
        method: "POST",
        body: {
          product_id: prod.id,
          product_name: prod.name,
          size,
          quantity: qty,
          cost_price: costPrice,
          sell_price: sellPrice,
          total_amount: totalAmount,
          net_profit: netProfit
        }
      });

      await sbRequest("products", {
        method: "PATCH",
        query: `id=eq.${prod.id}`,
        body: { stock_qty: Number(prod.stock_qty || 0) - qty }
      });

      e.target.reset();
      showToast("تم تسجيل البيع وخصم الكمية من المخزون.");
      await loadAllData();
    } catch (err) {
      alert("خطأ أثناء تسجيل البيع: " + err.message);
    }
  });

  document.getElementById("expense-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const title = document.getElementById("exp-title").value.trim();
    const category = document.getElementById("exp-category").value.trim() || "عام";
    const amount = Number(document.getElementById("exp-amount").value || 0);

    try {
      await sbRequest("expenses", {
        method: "POST",
        body: { title, category, amount }
      });

      e.target.reset();
      document.getElementById("exp-category").value = "تشغيل";
      showToast("تمت إضافة المصروف.");
      await loadAllData();
    } catch (err) {
      alert("خطأ أثناء حفظ المصروف: " + err.message);
    }
  });

  document.getElementById("zakat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const amount = Number(document.getElementById("zakat-amount").value || 0);
    const note = document.getElementById("zakat-note").value.trim() || "دفعة زكاة";

    try {
      await sbRequest("zakat_records", {
        method: "POST",
        body: { record_type: "out", amount, note }
      });

      e.target.reset();
      showToast("تم تسجيل دفعة الزكاة.");
      await loadAllData();
    } catch (err) {
      alert("خطأ أثناء تسجيل الزكاة: " + err.message);
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initTabs();
  initForms();
  initAuthEvents();

  if (sessionStorage.getItem(SESSION_AUTH_KEY) === "1") {
    unlockAdminUI();
  }
});
