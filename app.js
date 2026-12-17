// ==========================================
// 1. НАСТРОЙКИ АУКЦИОНА (МЕНЯЙ ЗДЕСЬ)
// ==========================================
const AUCTION_CONFIG = {
  auctionId: "lot-2026-12-01", // Меняй ID для каждого нового арта
  artistName: "MemASS",
  lotTitle: "Персонаж / Адопт #01",
  lotDescription: "Победитель получает PNG в высоком разрешении без водяного знака и версию на прозрачном фоне.",
  imageUrl: "./art-preview.png", // Замени art-preview.png на свой арт
  currency: "₽",
  sb: 1000,              // Начальная ставка
  mi: 200,               // Минимальный шаг
  ab: 5000,              // Автовыкуп (поставь null, если без AB)
  maxSingleJump: 1500,   // Порог предупреждения "ты точно не вписал лишний ноль?"
  endTimeISO: "2026-12-25T21:00:00+10:00", // Дата окончания с часовым поясом
  antiSnipeMinutes: 5,   // Продление при ставке в последние N минут
  cooldownSeconds: 20,   // Пауза между ставками с одного браузера
  paymentMethods: "СБП / Карта, DonationAlerts, Hipolink, PayPal (100% предоплата, 24ч)"
};

// ==========================================
// 2. КОНФИГ FIREBASE (ВСТАВЬ СВОЙ ДЛЯ GITHUB PAGES)
// Если оставить databaseURL пустым, сайт работает в локальном демо-режиме.
// ==========================================
const FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "",
  databaseURL: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};

// Черный список тупых заглушек вместо контакта
const BANNED_HANDLES = new Set([
  "admin", "test", "none", "null", "user", "username", "name",
  "me", "ya", "ls", "dm", "pm", "privet", "lol", "kek", "qwerty", "12345"
]);

const PLATFORM_LABELS = {
  telegram: "TG",
  x: "X",
  discord: "Discord"
};

const state = {
  highestBid: 0,
  highestBidderKey: "",
  highestBidderDisplay: "",
  endTime: new Date(AUCTION_CONFIG.endTimeISO).getTime(),
  closed: false,
  closedReason: "",
  extendedCount: 0,
  bids: [],
  pendingBid: null,
  modalUnlockTimer: null,
  modalCountdownLeft: 0,
  isSubmitting: false
};

const el = {
  demoBanner: document.getElementById("demoBanner"),
  artistName: document.getElementById("artistName"),
  lotCode: document.getElementById("lotCode"),
  statusPill: document.getElementById("statusPill"),
  statusText: document.getElementById("statusText"),
  artFrame: document.getElementById("artFrame"),
  artImage: document.getElementById("artImage"),
  watermarkLayer: document.getElementById("watermarkLayer"),
  lotTitle: document.getElementById("lotTitle"),
  lotDescription: document.getElementById("lotDescription"),
  antiSnipeText: document.getElementById("antiSnipeText"),
  paymentSummary: document.getElementById("paymentSummary"),
  currentPriceLabel: document.getElementById("currentPriceLabel"),
  currentPrice: document.getElementById("currentPrice"),
  currentLeader: document.getElementById("currentLeader"),
  countdownTimer: document.getElementById("countdownTimer"),
  snipeNotice: document.getElementById("snipeNotice"),
  sbValue: document.getElementById("sbValue"),
  miValue: document.getElementById("miValue"),
  abValue: document.getElementById("abValue"),
  bidForm: document.getElementById("bidForm"),
  contactPlatform: document.getElementById("contactPlatform"),
  contactInput: document.getElementById("contactInput"),
  contactHint: document.getElementById("contactHint"),
  currencyLabel: document.getElementById("currencyLabel"),
  bidAmount: document.getElementById("bidAmount"),
  btnMinStep: document.getElementById("btnMinStep"),
  btnDoubleStep: document.getElementById("btnDoubleStep"),
  minBidHint: document.getElementById("minBidHint"),
  formError: document.getElementById("formError"),
  submitBidBtn: document.getElementById("submitBidBtn"),
  abQuickBtn: document.getElementById("abQuickBtn"),
  cooldownHint: document.getElementById("cooldownHint"),
  bidCount: document.getElementById("bidCount"),
  historyList: document.getElementById("historyList"),
  confirmModal: document.getElementById("confirmModal"),
  modalAmount: document.getElementById("modalAmount"),
  modalContact: document.getElementById("modalContact"),
  modalPayment: document.getElementById("modalPayment"),
  modalWarning: document.getElementById("modalWarning"),
  confirmCheckbox: document.getElementById("confirmCheckbox"),
  modalCancelBtn: document.getElementById("modalCancelBtn"),
  modalConfirmBtn: document.getElementById("modalConfirmBtn")
};

let dbMode = "demo";
let fbRef = null;
let fbRunTransaction = null;

function formatMoney(num) {
  return `${Number(num).toLocaleString("ru-RU")} ${AUCTION_CONFIG.currency}`;
}

function getMinNextBid() {
  if (state.bids.length === 0 || state.highestBid === 0) {
    return AUCTION_CONFIG.sb;
  }
  const next = state.highestBid + AUCTION_CONFIG.mi;
  if (AUCTION_CONFIG.ab && next > AUCTION_CONFIG.ab) {
    return AUCTION_CONFIG.ab;
  }
  return next;
}

function isAuctionEnded() {
  return state.closed || Date.now() >= state.endTime;
}

function buildWatermark() {
  const text = `${AUCTION_CONFIG.artistName}  PREVIEW`;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="240" height="140">
      <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle"
        fill="#2c2438" font-family="sans-serif" font-size="16" font-weight="800"
        transform="rotate(-24 120 70)">${text}</text>
    </svg>
  `.trim();
  el.watermarkLayer.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function sanitizeAndValidateContact(rawValue, platform) {
  let clean = String(rawValue || "").trim();

  if (platform === "telegram") {
    clean = clean
      .replace(/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i, "")
      .replace(/^t\.me\//i, "")
      .replace(/[/?#].*$/, "")
      .replace(/^@+/, "");
  } else if (platform === "x") {
    clean = clean
      .replace(/^https?:\/\/(www\.)?(x\.com|twitter\.com)\//i, "")
      .replace(/^(x\.com|twitter\.com)\//i, "")
      .replace(/[/?#].*$/, "")
      .replace(/^@+/, "");
  } else if (platform === "discord") {
    clean = clean.replace(/^@+/, "");
  }

  clean = clean.trim();

  if (!clean) {
    return { ok: false, error: "Впиши свой юзернейм, иначе я не смогу с тобой связаться." };
  }

  if (/[а-яА-ЯёЁ]/.test(clean)) {
    return { ok: false, error: "Кириллица не подходит. Введи настоящий @юзернейм латиницей, а не имя." };
  }

  if (/\s/.test(clean)) {
    return { ok: false, error: "В юзернейме не должно быть пробелов." };
  }

  if (BANNED_HANDLES.has(clean.toLowerCase())) {
    return { ok: false, error: "Укажи реальный контакт, а не заглушку." };
  }

  if (platform === "telegram" && !/^[a-zA-Z0-9_]{5,32}$/.test(clean)) {
    return { ok: false, error: "Юзернейм в Telegram: от 5 до 32 символов (латиница, цифры и _)." };
  }

  if (platform === "x" && !/^[a-zA-Z0-9_]{3,15}$/.test(clean)) {
    return { ok: false, error: "Юзернейм в X: от 3 до 15 символов (латиница, цифры и _)." };
  }

  if (platform === "discord" && !/^[a-z0-9._]{2,32}$/.test(clean.toLowerCase())) {
    return { ok: false, error: "Юзернейм в Discord: от 2 до 32 символов (латиница, цифры, точка или _)." };
  }

  const normalizedKey = `${platform}:${clean.toLowerCase()}`;
  const display = platform === "discord"
    ? `${PLATFORM_LABELS[platform]}: ${clean.toLowerCase()}`
    : `${PLATFORM_LABELS[platform]}: @${clean}`;

  return { ok: true, key: normalizedKey, display, rawHandle: clean };
}

function getCooldownRemainingSec() {
  const storageKey = `auction_cd_${AUCTION_CONFIG.auctionId}`;
  const lastTs = Number(localStorage.getItem(storageKey) || 0);
  const diff = Math.ceil((lastTs + AUCTION_CONFIG.cooldownSeconds * 1000 - Date.now()) / 1000);
  return diff > 0 ? diff : 0;
}

function setCooldownNow() {
  const storageKey = `auction_cd_${AUCTION_CONFIG.auctionId}`;
  localStorage.setItem(storageKey, String(Date.now()));
}

function showError(msg) {
  el.formError.textContent = msg;
  el.formError.classList.remove("hidden");
}

function clearError() {
  el.formError.textContent = "";
  el.formError.classList.add("hidden");
}

function renderAll() {
  const ended = isAuctionEnded();
  const minNext = getMinNextBid();

  if (ended) {
    el.statusPill.classList.add("closed");
    el.statusText.textContent = state.closedReason === "AB" ? "Выкуплено по AB" : "Аукцион завершен";
  } else {
    el.statusPill.classList.remove("closed");
    el.statusText.textContent = "Аукцион идет";
  }

  if (state.bids.length === 0) {
    el.currentPriceLabel.textContent = "Стартовая цена";
    el.currentPrice.textContent = formatMoney(AUCTION_CONFIG.sb);
    el.currentLeader.textContent = "Ставок пока нет";
  } else {
    el.currentPriceLabel.textContent = ended ? "Победная ставка" : "Текущая ставка";
    el.currentPrice.textContent = formatMoney(state.highestBid);
    el.currentLeader.textContent = `Лидер: ${state.highestBidderDisplay}`;
  }

  if (state.extendedCount > 0) {
    el.snipeNotice.classList.remove("hidden");
    el.snipeNotice.textContent = `Антиснайпер сработал (${state.extendedCount}x)`;
  }

  el.minBidHint.textContent = ended
    ? "Прием ставок закрыт."
    : `Минимальная ставка сейчас: ${formatMoney(minNext)}`;

  el.btnMinStep.textContent = state.bids.length === 0 ? `Старт (${AUCTION_CONFIG.sb})` : `+${AUCTION_CONFIG.mi}`;
  el.btnDoubleStep.textContent = `+${AUCTION_CONFIG.mi * 2}`;

  if (AUCTION_CONFIG.ab) {
    el.abValue.textContent = formatMoney(AUCTION_CONFIG.ab);
    el.abQuickBtn.textContent = `Автовыкуп ${formatMoney(AUCTION_CONFIG.ab)}`;
    el.abQuickBtn.classList.remove("hidden");
  } else {
    el.abValue.textContent = "Нет";
    el.abQuickBtn.classList.add("hidden");
  }

  const cd = getCooldownRemainingSec();
  const controlsDisabled = ended || state.isSubmitting;
  el.contactPlatform.disabled = controlsDisabled;
  el.contactInput.disabled = controlsDisabled;
  el.bidAmount.disabled = controlsDisabled;
  el.btnMinStep.disabled = controlsDisabled;
  el.btnDoubleStep.disabled = controlsDisabled;
  el.submitBidBtn.disabled = controlsDisabled || cd > 0;
  el.abQuickBtn.disabled = controlsDisabled || cd > 0;

  if (!ended && cd > 0) {
    el.cooldownHint.classList.remove("hidden");
    el.cooldownHint.textContent = `Защита от спама: следующую ставку можно сделать через ${cd} сек.`;
  } else {
    el.cooldownHint.classList.add("hidden");
  }

  renderHistory();
}

function renderHistory() {
  el.bidCount.textContent = String(state.bids.length);
  el.historyList.innerHTML = "";

  if (state.bids.length === 0) {
    const li = document.createElement("li");
    li.className = "history-empty";
    li.textContent = "Пока тихо. Будь первым.";
    el.historyList.appendChild(li);
    return;
  }

  const sorted = [...state.bids].sort((a, b) => b.amount - a.amount || b.ts - a.ts);

  sorted.forEach((bid, index) => {
    const li = document.createElement("li");
    li.className = index === 0 ? "history-item top-bid" : "history-item";

    const whoDiv = document.createElement("div");
    whoDiv.className = "history-who";

    const handleSpan = document.createElement("span");
    handleSpan.className = "history-handle";
    handleSpan.textContent = bid.display;

    const timeSpan = document.createElement("span");
    timeSpan.className = "history-time";
    const dt = new Date(bid.ts);
    timeSpan.textContent = dt.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });

    whoDiv.appendChild(handleSpan);
    whoDiv.appendChild(timeSpan);

    const sumSpan = document.createElement("span");
    sumSpan.className = "history-sum";
    sumSpan.textContent = bid.isAB ? `${formatMoney(bid.amount)} (AB)` : formatMoney(bid.amount);

    li.appendChild(whoDiv);
    li.appendChild(sumSpan);
    el.historyList.appendChild(li);
  });
}

function updateTimerTick() {
  const diff = state.endTime - Date.now();
  if (state.closed || diff <= 0) {
    el.countdownTimer.textContent = "00:00:00";
    if (!state.closed) {
      state.closed = true;
      renderAll();
    }
    return;
  }

  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const pad = (n) => String(n).padStart(2, "0");
  el.countdownTimer.textContent = days > 0
    ? `${days}д ${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;

  const cd = getCooldownRemainingSec();
  if (cd > 0) {
    el.cooldownHint.classList.remove("hidden");
    el.cooldownHint.textContent = `Защита от спама: следующую ставку можно сделать через ${cd} сек.`;
    el.submitBidBtn.disabled = true;
    el.abQuickBtn.disabled = true;
  } else if (!isAuctionEnded() && !state.isSubmitting) {
    el.cooldownHint.classList.add("hidden");
    el.submitBidBtn.disabled = false;
    el.abQuickBtn.disabled = false;
  }
}

function openConfirmModal(amount, contactObj, isAB) {
  state.pendingBid = { amount, contactObj, isAB };
  el.modalAmount.textContent = isAB ? `${formatMoney(amount)} (Автовыкуп)` : formatMoney(amount);
  el.modalContact.textContent = contactObj.display;
  el.modalPayment.textContent = AUCTION_CONFIG.paymentMethods;

  el.confirmCheckbox.checked = false;
  clearInterval(state.modalUnlockTimer);

  const baseline = state.highestBid > 0 ? state.highestBid : AUCTION_CONFIG.sb;
  const isSuspiciousJump = !isAB && (amount - baseline > AUCTION_CONFIG.maxSingleJump);

  let lockSeconds = 0;
  if (isAB) {
    el.modalWarning.textContent = "Автовыкуп моментально закроет аукцион. Убедись, что готов(а) забрать арт за эту сумму.";
    el.modalWarning.classList.remove("hidden");
    lockSeconds = 3;
  } else if (isSuspiciousJump) {
    el.modalWarning.textContent = `Сумма сильно выше текущей (${formatMoney(baseline)}). Проверь внимательно, нет ли лишнего нуля.`;
    el.modalWarning.classList.remove("hidden");
    lockSeconds = 3;
  } else {
    el.modalWarning.classList.add("hidden");
  }

  state.modalCountdownLeft = lockSeconds;
  syncModalConfirmButton();

  if (lockSeconds > 0) {
    state.modalUnlockTimer = setInterval(() => {
      state.modalCountdownLeft -= 1;
      syncModalConfirmButton();
      if (state.modalCountdownLeft <= 0) {
        clearInterval(state.modalUnlockTimer);
      }
    }, 1000);
  }

  el.confirmModal.classList.remove("hidden");
}

function syncModalConfirmButton() {
  if (state.modalCountdownLeft > 0) {
    el.modalConfirmBtn.disabled = true;
    el.modalConfirmBtn.textContent = `Подожди (${state.modalCountdownLeft}с)`;
    return;
  }
  el.modalConfirmBtn.textContent = "Подтвердить ставку";
  el.modalConfirmBtn.disabled = !el.confirmCheckbox.checked || state.isSubmitting;
}

function closeConfirmModal() {
  clearInterval(state.modalUnlockTimer);
  state.pendingBid = null;
  el.confirmModal.classList.add("hidden");
}

function validateAndPrepareBid(requestedAmount, forceAB = false) {
  clearError();

  if (isAuctionEnded()) {
    showError("Аукцион уже завершен.");
    return;
  }

  const cd = getCooldownRemainingSec();
  if (cd > 0) {
    showError(`Подожди ${cd} сек. перед следующей ставкой.`);
    return;
  }

  const contact = sanitizeAndValidateContact(el.contactInput.value, el.contactPlatform.value);
  if (!contact.ok) {
    showError(contact.error);
    el.contactInput.focus();
    return;
  }

  el.contactInput.value = el.contactPlatform.value === "discord"
    ? contact.rawHandle.toLowerCase()
    : `@${contact.rawHandle}`;

  if (state.highestBidderKey && state.highestBidderKey === contact.key) {
    showError("Твоя ставка и так сейчас лидирует. Не перебивай сам себя.");
    return;
  }

  const amount = Number(requestedAmount);
  const minNext = getMinNextBid();

  if (!Number.isInteger(amount) || amount <= 0) {
    showError("Введи целое число без букв и пробелов.");
    return;
  }

  if (amount < minNext) {
    showError(`Слишком мало. Минимальная ставка сейчас: ${formatMoney(minNext)}.`);
    return;
  }

  if (AUCTION_CONFIG.ab && amount > AUCTION_CONFIG.ab) {
    showError(`Ставка выше автовыкупа (${formatMoney(AUCTION_CONFIG.ab)}). Нажми кнопку Автовыкупа.`);
    return;
  }

  const isAB = Boolean(AUCTION_CONFIG.ab && (forceAB || amount === AUCTION_CONFIG.ab));
  openConfirmModal(amount, contact, isAB);
}

// ==========================================
// 3. СОХРАНЕНИЕ СТАВКИ (DEMO / FIREBASE)
// ==========================================
function applySnapshotData(data) {
  if (!data) {
    state.highestBid = 0;
    state.highestBidderKey = "";
    state.highestBidderDisplay = "";
    state.endTime = new Date(AUCTION_CONFIG.endTimeISO).getTime();
    state.closed = false;
    state.closedReason = "";
    state.extendedCount = 0;
    state.bids = [];
  } else {
    state.highestBid = Number(data.highestBid || 0);
    state.highestBidderKey = data.highestBidderKey || "";
    state.highestBidderDisplay = data.highestBidderDisplay || "";
    state.endTime = Number(data.endTime || new Date(AUCTION_CONFIG.endTimeISO).getTime());
    state.closed = Boolean(data.closed);
    state.closedReason = data.closedReason || "";
    state.extendedCount = Number(data.extendedCount || 0);
    state.bids = data.bids ? Object.values(data.bids) : [];
  }
  renderAll();
}

function getDemoStorageKey() {
  return `demo_auction_state_${AUCTION_CONFIG.auctionId}`;
}

async function commitBidToStorage(bidPayload) {
  const { amount, contactObj, isAB } = bidPayload;
  const now = Date.now();
  const snipeMs = AUCTION_CONFIG.antiSnipeMinutes * 60 * 1000;

  if (dbMode === "demo") {
    const raw = localStorage.getItem(getDemoStorageKey());
    const current = raw ? JSON.parse(raw) : {
      highestBid: 0,
      highestBidderKey: "",
      highestBidderDisplay: "",
      endTime: new Date(AUCTION_CONFIG.endTimeISO).getTime(),
      closed: false,
      closedReason: "",
      extendedCount: 0,
      bids: {}
    };

    const minAllowed = current.highestBid === 0
      ? AUCTION_CONFIG.sb
      : Math.min(current.highestBid + AUCTION_CONFIG.mi, AUCTION_CONFIG.ab || Infinity);

    if (current.closed || now >= current.endTime) {
      throw new Error("Аукцион успел завершиться.");
    }
    if (amount < minAllowed) {
      throw new Error(`Кто-то уже перебил ставку. Новый минимум: ${formatMoney(minAllowed)}.`);
    }
    if (current.highestBidderKey === contactObj.key) {
      throw new Error("Твоя ставка уже лидирует.");
    }

    const bidId = `b_${now}_${Math.floor(Math.random() * 1000)}`;
    current.bids[bidId] = {
      amount,
      key: contactObj.key,
      display: contactObj.display,
      ts: now,
      isAB
    };
    current.highestBid = amount;
    current.highestBidderKey = contactObj.key;
    current.highestBidderDisplay = contactObj.display;

    if (isAB) {
      current.closed = true;
      current.closedReason = "AB";
    } else if (current.endTime - now <= snipeMs) {
      current.endTime = now + snipeMs;
      current.extendedCount = (current.extendedCount || 0) + 1;
    }

    localStorage.setItem(getDemoStorageKey(), JSON.stringify(current));
    applySnapshotData(current);
    return;
  }

  let rejectReason = "";
  const result = await fbRunTransaction(fbRef, (current) => {
    const base = current || {
      highestBid: 0,
      highestBidderKey: "",
      highestBidderDisplay: "",
      endTime: new Date(AUCTION_CONFIG.endTimeISO).getTime(),
      closed: false,
      closedReason: "",
      extendedCount: 0,
      bids: {}
    };

    const minAllowed = base.highestBid === 0
      ? AUCTION_CONFIG.sb
      : Math.min(base.highestBid + AUCTION_CONFIG.mi, AUCTION_CONFIG.ab || Infinity);

    if (base.closed || now >= base.endTime) {
      rejectReason = "Аукцион уже закрылся.";
      return;
    }
    if (amount < minAllowed) {
      rejectReason = `Тебя опередили на долю секунды. Минимум теперь: ${formatMoney(minAllowed)}.`;
      return;
    }
    if (base.highestBidderKey === contactObj.key) {
      rejectReason = "Твоя ставка уже лидирует.";
      return;
    }

    if (!base.bids) base.bids = {};
    const bidId = `b_${now}_${Math.floor(Math.random() * 10000)}`;
    base.bids[bidId] = {
      amount,
      key: contactObj.key,
      display: contactObj.display,
      ts: now,
      isAB
    };
    base.highestBid = amount;
    base.highestBidderKey = contactObj.key;
    base.highestBidderDisplay = contactObj.display;

    if (isAB) {
      base.closed = true;
      base.closedReason = "AB";
    } else if (base.endTime - now <= snipeMs) {
      base.endTime = now + snipeMs;
      base.extendedCount = (base.extendedCount || 0) + 1;
    }

    return base;
  });

  if (!result.committed) {
    throw new Error(rejectReason || "Не удалось принять ставку. Обнови страницу и попробуй снова.");
  }
}

async function initBackend() {
  if (FIREBASE_CONFIG.databaseURL) {
    try {
      const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js");
      const { getDatabase, ref, onValue, runTransaction } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");

      const app = initializeApp(FIREBASE_CONFIG);
      const db = getDatabase(app);
      fbRef = ref(db, `auctions/${AUCTION_CONFIG.auctionId}`);
      fbRunTransaction = runTransaction;
      dbMode = "firebase";

      onValue(fbRef, (snapshot) => {
        applySnapshotData(snapshot.val());
      });
      return;
    } catch (err) {
      console.error("Ошибка Firebase:", err);
      showError("Не удалось подключиться к базе ставок. Проверь интернет или VPN.");
    }
  }

  dbMode = "demo";
  el.demoBanner.classList.remove("hidden");
  const saved = localStorage.getItem(getDemoStorageKey());
  applySnapshotData(saved ? JSON.parse(saved) : null);
}

// ==========================================
// 4. ИНИЦИАЛИЗАЦИЯ UI И СОБЫТИЙ
// ==========================================
function initUI() {
  el.artistName.textContent = AUCTION_CONFIG.artistName;
  el.lotCode.textContent = AUCTION_CONFIG.auctionId.toUpperCase();
  el.lotTitle.textContent = AUCTION_CONFIG.lotTitle;
  el.lotDescription.textContent = AUCTION_CONFIG.lotDescription;
  el.artImage.src = AUCTION_CONFIG.imageUrl;
  el.currencyLabel.textContent = AUCTION_CONFIG.currency;
  el.sbValue.textContent = formatMoney(AUCTION_CONFIG.sb);
  el.miValue.textContent = formatMoney(AUCTION_CONFIG.mi);
  el.antiSnipeText.textContent = `Антиснайпер: +${AUCTION_CONFIG.antiSnipeMinutes} мин`;
  el.paymentSummary.textContent = AUCTION_CONFIG.paymentMethods;

  buildWatermark();

  el.artFrame.addEventListener("contextmenu", (e) => e.preventDefault());

  el.bidAmount.addEventListener("input", () => {
    el.bidAmount.value = el.bidAmount.value.replace(/\D+/g, "").slice(0, 7);
    clearError();
  });

  el.contactInput.addEventListener("input", clearError);

  el.contactPlatform.addEventListener("change", () => {
    el.contactInput.placeholder = el.contactPlatform.value === "discord" ? "username" : "@username";
    clearError();
  });

  el.btnMinStep.addEventListener("click", () => {
    el.bidAmount.value = String(getMinNextBid());
    clearError();
  });

  el.btnDoubleStep.addEventListener("click", () => {
    const base = state.bids.length === 0 ? AUCTION_CONFIG.sb : state.highestBid;
    let val = base + AUCTION_CONFIG.mi * 2;
    if (AUCTION_CONFIG.ab && val > AUCTION_CONFIG.ab) val = AUCTION_CONFIG.ab;
    el.bidAmount.value = String(val);
    clearError();
  });

  el.abQuickBtn.addEventListener("click", () => {
    if (!AUCTION_CONFIG.ab) return;
    el.bidAmount.value = String(AUCTION_CONFIG.ab);
    validateAndPrepareBid(AUCTION_CONFIG.ab, true);
  });

  el.bidForm.addEventListener("submit", (e) => {
    e.preventDefault();
    validateAndPrepareBid(el.bidAmount.value, false);
  });

  el.confirmCheckbox.addEventListener("change", syncModalConfirmButton);
  el.modalCancelBtn.addEventListener("click", closeConfirmModal);

  el.modalConfirmBtn.addEventListener("click", async () => {
    if (!state.pendingBid || state.isSubmitting) return;
    state.isSubmitting = true;
    syncModalConfirmButton();

    try {
      await commitBidToStorage(state.pendingBid);
      setCooldownNow();
      el.bidAmount.value = "";
      closeConfirmModal();
      renderAll();
    } catch (err) {
      closeConfirmModal();
      showError(err.message || "Ошибка при отправке ставки.");
    } finally {
      state.isSubmitting = false;
      renderAll();
    }
  });

  setInterval(updateTimerTick, 1000);
}

initUI();
initBackend();
