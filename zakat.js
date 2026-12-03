
/* =====================================================
   IQRANIX — ZAKAT CALCULATOR
   Live prices: Cloudflare Worker + KV
   Currency support: KES, USD, GBP, EUR, SAR
===================================================== */

const PRICE_API =
    "https://iqranix-zakat-prices.athmanbilal16.workers.dev/prices";

const CURRENCIES = {
    KES: { symbol: "KES", locale: "en-KE" },
    USD: { symbol: "$", locale: "en-US" },
    GBP: { symbol: "£", locale: "en-GB" },
    EUR: { symbol: "€", locale: "de-DE" },
    SAR: { symbol: "SAR", locale: "en-SA" }
};

const ZAKAT_RATE = 0.025;
const GOLD_NISAB_GRAMS = 85;
const SILVER_NISAB_GRAMS = 595;

let currentCurrency = "KES";

let metalPrices = {
    gold: null,
    silver: null,
    goldSource: "",
    silverSource: "",
    mode: "unavailable"
};


/* =====================================================
   DOM ELEMENTS
===================================================== */

const currencySelect = document.getElementById("currencySelect");

const priceStatus = document.getElementById("priceStatus");
const priceStatusText = document.getElementById("priceStatusText");

const goldPriceDisplay = document.getElementById("goldPriceDisplay");
const silverPriceDisplay = document.getElementById("silverPriceDisplay");
const nisabValue = document.getElementById("nisabValue");

const calculateButton = document.getElementById("calculateZakat");
const resultsSection = document.getElementById("zakatResults");
const resetButton = document.getElementById("resetCalculator");


/* =====================================================
   HELPER FUNCTIONS
===================================================== */

function getElement(id) {
    return document.getElementById(id);
}


function getNumber(id) {
    const element = getElement(id);

    if (!element) return 0;

    const value = Number(element.value);

    if (!Number.isFinite(value)) return 0;

    return value;
}


function formatMoney(amount) {
    const currency = CURRENCIES[currentCurrency];

    return new Intl.NumberFormat(currency.locale, {
        style: "currency",
        currency: currentCurrency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(amount);
}


function formatPrice(amount) {
    return formatMoney(amount) + " / gram";
}


function setPriceStatus(message, status = "normal") {
    if (!priceStatus || !priceStatusText) return;

    priceStatusText.textContent = message;

    priceStatus.classList.remove("success", "error");

    if (status === "success") {
        priceStatus.classList.add("success");
    }

    if (status === "error") {
        priceStatus.classList.add("error");
    }
}


function getSelectedNisabMethod() {
    const selected = document.querySelector(
        'input[name="nisabMethod"]:checked'
    );

    return selected ? selected.value : "silver";
}


function getNisabAmount() {
    if (metalPrices.gold === null || metalPrices.silver === null) {
        return null;
    }

    if (getSelectedNisabMethod() === "gold") {
        return metalPrices.gold * GOLD_NISAB_GRAMS;
    }

    return metalPrices.silver * SILVER_NISAB_GRAMS;
}


function updateCurrencyLabels() {
    const currency = CURRENCIES[currentCurrency];

    document.querySelectorAll("[data-currency-symbol]").forEach(element => {
        element.textContent = currency.symbol;
    });
}


function updateMetalDisplays() {
    if (metalPrices.gold !== null) {
        goldPriceDisplay.textContent = formatPrice(metalPrices.gold);
    } else {
        goldPriceDisplay.textContent = "Unavailable";
    }

    if (metalPrices.silver !== null) {
        silverPriceDisplay.textContent = formatPrice(metalPrices.silver);
    } else {
        silverPriceDisplay.textContent = "Unavailable";
    }

    const nisab = getNisabAmount();

    nisabValue.textContent =
        nisab === null ? "Unavailable" : formatMoney(nisab);
}


function isValidPrice(value) {
    return (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value > 0
    );
}


/* =====================================================
   MANUAL PRICE FALLBACK
===================================================== */

function createManualPricePanel() {
    if (getElement("manualPricePanel")) return;

    const panel = document.createElement("div");

    panel.id = "manualPricePanel";
    panel.hidden = true;

    panel.style.cssText = `
        margin-top: 14px;
        padding: 15px;
        border: 1px solid rgba(232,201,135,.22);
        border-radius: 13px;
        background: rgba(232,201,135,.045);
    `;

    const heading = document.createElement("strong");

    heading.textContent = "Manual metal prices";
    heading.style.cssText = `
        display:block;
        color:#e8c987;
        font-size:12px;
        margin-bottom:7px;
    `;

    const description = document.createElement("p");

    description.textContent =
        "Live prices are unavailable. Enter verified current market prices per gram in your selected currency. Do not guess these values.";

    description.style.cssText = `
        color:#a5afba;
        font-size:10px;
        line-height:1.7;
        margin-bottom:13px;
    `;

    const goldLabel = document.createElement("label");

    goldLabel.htmlFor = "manualGoldPrice";
    goldLabel.textContent = "Gold price per gram";
    goldLabel.style.cssText = `
        display:block;
        color:#dce1e5;
        font-size:11px;
        margin-bottom:6px;
    `;

    const goldInput = document.createElement("input");

    goldInput.id = "manualGoldPrice";
    goldInput.type = "number";
    goldInput.min = "0";
    goldInput.step = "0.01";
    goldInput.inputMode = "decimal";
    goldInput.placeholder = "Enter verified gold price";

    const silverLabel = document.createElement("label");

    silverLabel.htmlFor = "manualSilverPrice";
    silverLabel.textContent = "Silver price per gram";
    silverLabel.style.cssText = `
        display:block;
        color:#dce1e5;
        font-size:11px;
        margin:14px 0 6px;
    `;

    const silverInput = document.createElement("input");

    silverInput.id = "manualSilverPrice";
    silverInput.type = "number";
    silverInput.min = "0";
    silverInput.step = "0.01";
    silverInput.inputMode = "decimal";
    silverInput.placeholder = "Enter verified silver price";

    [goldInput, silverInput].forEach(input => {
        input.style.cssText = `
            width:100%;
            min-height:48px;
            padding:0 12px;
            border:1px solid rgba(255,255,255,.1);
            border-radius:10px;
            background:#0b1928;
            color:#f8f7f2;
            font:600 13px 'DM Sans',sans-serif;
            outline:none;
        `;

        input.addEventListener("input", applyManualPrices);
    });

    const note = document.createElement("p");

    note.textContent =
        "Manual prices are used only for this calculation and are not verified by IQRANIX.";

    note.style.cssText = `
        margin-top:12px;
        color:#a5afba;
        font-size:9px;
        line-height:1.7;
    `;

    panel.append(
        heading,
        description,
        goldLabel,
        goldInput,
        silverLabel,
        silverInput,
        note
    );

    priceStatus.insertAdjacentElement("afterend", panel);
}


function showManualPricePanel() {
    createManualPricePanel();

    const panel = getElement("manualPricePanel");

    if (panel) panel.hidden = false;
}


function hideManualPricePanel() {
    const panel = getElement("manualPricePanel");

    if (panel) panel.hidden = true;
}


function applyManualPrices() {
    const gold = Number(getElement("manualGoldPrice")?.value);
    const silver = Number(getElement("manualSilverPrice")?.value);

    metalPrices.gold = isValidPrice(gold) ? gold : null;
    metalPrices.silver = isValidPrice(silver) ? silver : null;

    metalPrices.goldSource = "Manually entered";
    metalPrices.silverSource = "Manually entered";
    metalPrices.mode = "manual";

    updateMetalDisplays();

    if (metalPrices.gold !== null && metalPrices.silver !== null) {
        setPriceStatus(
            "Using manually entered prices. Please verify their accuracy.",
            "error"
        );
    } else {
        setPriceStatus(
            "Enter both verified gold and silver prices to continue.",
            "error"
        );
    }
}


/* =====================================================
   FETCH LIVE PRICES
===================================================== */

async function fetchMetalPrices() {
    currentCurrency = currencySelect.value;

    updateCurrencyLabels();

    metalPrices = {
        gold: null,
        silver: null,
        goldSource: "",
        silverSource: "",
        mode: "unavailable"
    };

    updateMetalDisplays();

    setPriceStatus("Checking live metal prices...");

    hideManualPricePanel();

    const url =
        `${PRICE_API}?currency=${encodeURIComponent(currentCurrency)}`;

    try {
        const response = await fetch(url, {
            method: "GET",
            cache: "no-store",
            headers: {
                "Accept": "application/json"
            }
        });

        const data = await response.json();

        if (!response.ok || data.error) {
            throw new Error(
                data.message || data.error || "Price service unavailable."
            );
        }

        /*
          Supports either a flat response or a nested prices object.
        */

        const prices = data.prices || data.data || data;

        const returnedCurrency =
            data.currency || prices.currency || currentCurrency;

        if (returnedCurrency !== currentCurrency) {
            throw new Error("The price service returned a different currency.");
        }

        const gold = Number(prices.goldPricePerGram);
        const silver = Number(prices.silverPricePerGram);

        if (!isValidPrice(gold) || !isValidPrice(silver)) {
            throw new Error("The returned metal prices are invalid.");
        }

        metalPrices = {
            gold,
            silver,
            goldSource:
                prices.goldSource || data.goldSource || "Price provider",
            silverSource:
                prices.silverSource || data.silverSource || "Price provider",
            mode: "live"
        };

        updateMetalDisplays();

        setPriceStatus(
            `Live prices loaded successfully. Gold: ${metalPrices.goldSource}. Silver: ${metalPrices.silverSource}.`,
            "success"
        );

    } catch (error) {
        console.error("IQRANIX price service:", error);

        metalPrices = {
            gold: null,
            silver: null,
            goldSource: "",
            silverSource: "",
            mode: "unavailable"
        };

        updateMetalDisplays();

        setPriceStatus(
            "Live prices are unavailable. You can enter verified prices manually.",
            "error"
        );

        showManualPricePanel();
    }
}


/* =====================================================
   CALCULATE ASSETS
===================================================== */

function calculateGoldValue() {
    const grams = getNumber("goldGrams");
    const purity = getNumber("goldPurity");

    if (grams <= 0 || metalPrices.gold === null) return 0;

    /*
      The API gold price is treated as a 24K price per gram.
      Purity adjusts the value of lower-karat gold.
    */

    return grams * metalPrices.gold * (purity / 24);
}


function calculateSilverValue() {
    const grams = getNumber("silverGrams");

    if (grams <= 0 || metalPrices.silver === null) return 0;

    return grams * metalPrices.silver;
}


function calculateTotalAssets() {
    const cash =
        getNumber("cashSavings") +
        getNumber("bankSavings") +
        getNumber("otherCash");

    const gold = calculateGoldValue();
    const silver = calculateSilverValue();

    const investments = getNumber("investmentValue");

    const business =
        getNumber("businessAssets") +
        getNumber("businessReceivables");

    return {
        cash,
        gold,
        silver,
        investments,
        business,
        total: cash + gold + silver + investments + business
    };
}


/* =====================================================
   INPUT VALIDATION
===================================================== */

function validateInputs() {
    const inputs = document.querySelectorAll(
        '.calculator-card input[type="number"]'
    );

    for (const input of inputs) {
        if (input.value.trim() === "") continue;

        const value = Number(input.value);

        if (!Number.isFinite(value) || value < 0) {
            input.focus();

            alert(
                "Please enter valid amounts. Negative values are not allowed."
            );

            return false;
        }
    }

    if (
        metalPrices.gold === null ||
        metalPrices.silver === null
    ) {
        alert(
            "Gold and silver prices are required to calculate the Nisab threshold. Please load live prices or enter verified manual prices."
        );

        return false;
    }

    return true;
}


/* =====================================================
   DISPLAY RESULTS
===================================================== */

function displayResults() {
    if (!validateInputs()) return;

    const assets = calculateTotalAssets();

    const liabilities = getNumber("liabilities");

    const netWealth = Math.max(
        0,
        assets.total - liabilities
    );

    const nisab = getNisabAmount();

    if (nisab === null || nisab <= 0) {
        alert("The Nisab threshold could not be calculated.");
        return;
    }

    const eligible = netWealth >= nisab;

    const zakatDue = eligible
        ? netWealth * ZAKAT_RATE
        : 0;

    getElement("zakatDue").textContent =
        formatMoney(zakatDue);

    getElement("resultAssets").textContent =
        formatMoney(assets.total);

    getElement("resultLiabilities").textContent =
        formatMoney(liabilities);

    getElement("resultNetWealth").textContent =
        formatMoney(netWealth);

    getElement("resultNisab").textContent =
        formatMoney(nisab);

    const eligibilityElement = getElement("zakatEligibility");

    if (eligible) {
        eligibilityElement.textContent =
            "Your entered net wealth meets the selected Nisab threshold.";

        eligibilityElement.style.color = "#79cba1";
        eligibilityElement.style.background =
            "rgba(121,203,161,.08)";
        eligibilityElement.style.borderColor =
            "rgba(121,203,161,.2)";
    } else {
        eligibilityElement.textContent =
            "Your entered net wealth is below the selected Nisab threshold.";

        eligibilityElement.style.color = "#e8c987";
        eligibilityElement.style.background =
            "rgba(232,201,135,.08)";
        eligibilityElement.style.borderColor =
            "rgba(232,201,135,.2)";
    }

    resultsSection.hidden = false;

    resultsSection.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


/* =====================================================
   RESET CALCULATOR
===================================================== */

function resetCalculator() {
    const fields = document.querySelectorAll(
        ".calculator-card input"
    );

    fields.forEach(input => {
        if (input.type === "radio") {
            input.checked = input.value === "silver";
        } else {
            input.value = "";
        }
    });

    resultsSection.hidden = true;

    fetchMetalPrices();
}


/* =====================================================
   EVENT LISTENERS
===================================================== */

if (currencySelect) {
    currencySelect.addEventListener("change", () => {
        fetchMetalPrices();
    });
}

if (calculateButton) {
    calculateButton.addEventListener("click", displayResults);
}

if (resetButton) {
    resetButton.addEventListener("click", resetCalculator);
}

document.querySelectorAll('input[name="nisabMethod"]').forEach(input => {
    input.addEventListener("change", updateMetalDisplays);
});


/* =====================================================
   START
===================================================== */

createManualPricePanel();
fetchMetalPrices();
