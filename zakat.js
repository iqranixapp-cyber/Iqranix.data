"use strict";

/* =========================================
   IQRANIX ZAKAT CALCULATOR
   Live prices: Cloudflare Worker
========================================= */

const PRICE_API =
    "https://iqranix-zakat-prices.athmanbilal16.workers.dev/prices";

const CURRENCY_LOCALES = {
    KES: "en-KE",
    USD: "en-US",
    GBP: "en-GB",
    EUR: "de-DE",
    SAR: "en-SA"
};

const NISAB_WEIGHTS = {
    iqranix: {
        gold: 87.48,
        silver: 612.36
    },
    alternative: {
        gold: 85,
        silver: 595
    }
};

const CURRENCY_NAMES = {
    KES: "Kenyan Shillings",
    USD: "US Dollars",
    GBP: "British Pounds",
    EUR: "Euros",
    SAR: "Saudi Riyals"
};

let currentCurrency = "KES";

let marketPrices = {
    gold: null,
    silver: null,
    goldUpdatedAt: null,
    silverUpdatedAt: null,
    retrievedAt: null
};

let manualPricesActive = false;

const $ = (id) => document.getElementById(id);


/* =========================================
   ELEMENTS
========================================= */

const currencySelect = $("currencySelect");

const priceStatus = $("priceStatus");
const priceUpdated = $("priceUpdated");

const goldMarketPrice = $("goldMarketPrice");
const silverMarketPrice = $("silverMarketPrice");

const manualPriceToggle = $("manualPriceToggle");
const manualPriceBox = $("manualPriceBox");
const manualGoldPrice = $("manualGoldPrice");
const manualSilverPrice = $("manualSilverPrice");

const applyManualPrices = $("applyManualPrices");
const useLivePrices = $("useLivePrices");

const calculateButton = $("calculateButton");
const resultsSection = $("resultsSection");
const resetButton = $("resetButton");

const nisabMethod = $("nisabMethod");
const metalValuePreview = $("metalValuePreview");


/* =========================================
   CURRENCY FORMATTING
========================================= */

function formatMoney(amount, currency = currentCurrency) {
    const safeAmount = Number.isFinite(amount) ? amount : 0;

    try {
        return new Intl.NumberFormat(
            CURRENCY_LOCALES[currency] || "en",
            {
                style: "currency",
                currency,
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }
        ).format(safeAmount);
    } catch (error) {
        return `${currency} ${safeAmount.toFixed(2)}`;
    }
}

function formatPrice(amount) {
    if (!Number.isFinite(amount)) {
        return "—";
    }

    return formatMoney(amount);
}

function formatDate(dateString) {
    if (!dateString) {
        return null;
    }

    const date = new Date(dateString);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return new Intl.DateTimeFormat(
        undefined,
        {
            dateStyle: "medium",
            timeStyle: "short"
        }
    ).format(date);
}


/* =========================================
   PRICE STATUS
========================================= */

function setPriceStatus(message, state = "") {
    priceStatus.textContent = message;

    const indicator = priceStatus.closest(".live-indicator");

    if (indicator) {
        indicator.classList.remove("is-live", "is-error");

        if (state === "live") {
            indicator.classList.add("is-live");
        }

        if (state === "error") {
            indicator.classList.add("is-error");
        }
    }
}


/* =========================================
   DISPLAY MARKET PRICES
========================================= */

function displayMarketPrices() {
    goldMarketPrice.textContent = formatPrice(marketPrices.gold);
    silverMarketPrice.textContent = formatPrice(marketPrices.silver);

    if (manualPricesActive) {
        priceUpdated.textContent =
            "Using manually entered prices. Check that your market quotes are current.";
        return;
    }

    const goldDate = formatDate(marketPrices.goldUpdatedAt);
    const silverDate = formatDate(marketPrices.silverUpdatedAt);

    if (goldDate && silverDate && goldDate === silverDate) {
        priceUpdated.textContent =
            `Metal market data timestamp: ${goldDate}.`;
    } else if (goldDate || silverDate) {
        const details = [];

        if (goldDate) {
            details.push(`Gold: ${goldDate}`);
        }

        if (silverDate) {
            details.push(`Silver: ${silverDate}`);
        }

        priceUpdated.textContent =
            `Metal market data timestamps — ${details.join(" | ")}.`;
    } else if (marketPrices.retrievedAt) {
        const retrieved = formatDate(marketPrices.retrievedAt);

        priceUpdated.textContent = retrieved
            ? `Prices retrieved from the service: ${retrieved}. The market update time was not supplied.`
            : "Market update time was not supplied by the service.";
    } else {
        priceUpdated.textContent =
            "Market update time was not supplied by the service.";
    }
}


/* =========================================
   FETCH LIVE METAL PRICES
========================================= */

async function fetchMetalPrices() {
    if (manualPricesActive) {
        return;
    }

    setPriceStatus("Updating");

    priceUpdated.textContent =
        "Connecting to the IQRANIX price service…";

    const requestUrl = new URL(PRICE_API);

    requestUrl.searchParams.set("currency", currentCurrency);

    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, 15000);

    try {
        const response = await fetch(requestUrl.toString(), {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
            headers: {
                "Accept": "application/json"
            }
        });

        if (!response.ok) {
            throw new Error(
                `Price service returned HTTP ${response.status}`
            );
        }

        const data = await response.json();

        const gold = Number(data.goldPricePerGram);
        const silver = Number(data.silverPricePerGram);

        if (
            data.currency !== currentCurrency ||
            !Number.isFinite(gold) ||
            !Number.isFinite(silver) ||
            gold <= 0 ||
            silver <= 0
        ) {
            throw new Error("The price service returned invalid price data.");
        }

        marketPrices = {
            gold,
            silver,
            goldUpdatedAt: data.goldUpdatedAt || null,
            silverUpdatedAt: data.silverUpdatedAt || null,
            retrievedAt: data.retrievedAt || null
        };

        setPriceStatus("Prices loaded", "live");

        displayMarketPrices();
        updateMetalPreview();
        updateNisabLabels();

    } catch (error) {
        console.error("IQRANIX price service error:", error);

        marketPrices = {
            gold: null,
            silver: null,
            goldUpdatedAt: null,
            silverUpdatedAt: null,
            retrievedAt: null
        };

        goldMarketPrice.textContent = "Unavailable";
        silverMarketPrice.textContent = "Unavailable";

        setPriceStatus("Unavailable", "error");

        priceUpdated.textContent =
            "Live prices could not be loaded. You can enter current prices manually.";

        updateMetalPreview();
        updateNisabLabels();

    } finally {
        clearTimeout(timeout);
    }
}


/* =========================================
   MANUAL PRICE ENTRY
========================================= */

manualPriceToggle.addEventListener("click", () => {
    manualPriceBox.hidden = !manualPriceBox.hidden;

    manualPriceToggle.innerHTML = manualPriceBox.hidden
        ? 'Enter prices manually <span aria-hidden="true">＋</span>'
        : 'Hide manual prices <span aria-hidden="true">−</span>';
});


applyManualPrices.addEventListener("click", () => {
    const gold = Number(manualGoldPrice.value);
    const silver = Number(manualSilverPrice.value);

    if (
        manualGoldPrice.value.trim() === "" ||
        manualSilverPrice.value.trim() === "" ||
        !Number.isFinite(gold) ||
        !Number.isFinite(silver) ||
        gold <= 0 ||
        silver <= 0
    ) {
        alert("Please enter valid positive gold and silver prices.");
        return;
    }

    manualPricesActive = true;

    marketPrices = {
        gold,
        silver,
        goldUpdatedAt: null,
        silverUpdatedAt: null,
        retrievedAt: null
    };

    setPriceStatus("Manual prices");

    displayMarketPrices();
    updateMetalPreview();
    updateNisabLabels();

    manualPriceBox.hidden = true;

    manualPriceToggle.innerHTML =
        'Edit manual prices <span aria-hidden="true">＋</span>';
});


useLivePrices.addEventListener("click", () => {
    manualPricesActive = false;

    manualGoldPrice.value = "";
    manualSilverPrice.value = "";

    manualPriceBox.hidden = true;

    manualPriceToggle.innerHTML =
        'Enter prices manually <span aria-hidden="true">＋</span>';

    fetchMetalPrices();
});


/* =========================================
   CURRENCY CHANGES
========================================= */

currencySelect.addEventListener("change", () => {
    currentCurrency = currencySelect.value;

    manualPricesActive = false;

    manualGoldPrice.value = "";
    manualSilverPrice.value = "";

    manualPriceBox.hidden = true;

    manualPriceToggle.innerHTML =
        'Enter prices manually <span aria-hidden="true">＋</span>';

    fetchMetalPrices();
});


/* =========================================
   SAFE INPUT READING
========================================= */

function readAmount(id) {
    const input = $(id);
    const raw = input.value.trim();

    input.setCustomValidity("");

    if (raw === "") {
        return 0;
    }

    const value = Number(raw);

    if (!Number.isFinite(value) || value < 0) {
        input.setCustomValidity(
            "Please enter a valid amount that is zero or greater."
        );

        input.reportValidity();

        throw new Error("Invalid amount entered.");
    }

    return value;
}


/* =========================================
   GET NISAB WEIGHTS
========================================= */

function getNisabWeights() {
    const method = nisabMethod.value;

    return NISAB_WEIGHTS[method] || NISAB_WEIGHTS.iqranix;
}


function getSelectedNisabStandard() {
    const selected = document.querySelector(
        'input[name="nisabStandard"]:checked'
    );

    return selected ? selected.value : "silver";
}


/* =========================================
   UPDATE NISAB LABELS
========================================= */

function updateNisabLabels() {
    const weights = getNisabWeights();

    $("goldNisabWeight").textContent =
        `${weights.gold.toFixed(2)} g`;

    $("silverNisabWeight").textContent =
        `${weights.silver.toFixed(2)} g`;
}


nisabMethod.addEventListener("change", updateNisabLabels);


/* =========================================
   GOLD AND SILVER VALUATION
========================================= */

function calculateMetalValues() {
    const goldGrams = readAmount("goldGrams");
    const silverGrams = readAmount("silverGrams");

    const purity = Number($("goldPurity").value);

    if (
        !Number.isFinite(purity) ||
        purity <= 0 ||
        purity > 24
    ) {
        throw new Error("Please select a valid gold purity.");
    }

    if (goldGrams > 0 && (!marketPrices.gold || marketPrices.gold <= 0)) {
        throw new Error(
            "A valid gold price is needed to value your gold. Load live prices or enter a manual price."
        );
    }

    if (silverGrams > 0 && (!marketPrices.silver || marketPrices.silver <= 0)) {
        throw new Error(
            "A valid silver price is needed to value your silver. Load live prices or enter a manual price."
        );
    }

    const pureGoldEquivalent = goldGrams * (purity / 24);

    const goldValue =
        pureGoldEquivalent * (marketPrices.gold || 0);

    const silverValue =
        silverGrams * (marketPrices.silver || 0);

    return {
        goldGrams,
        silverGrams,
        purity,
        pureGoldEquivalent,
        goldValue,
        silverValue
    };
}


/* =========================================
   LIVE METAL PREVIEW
========================================= */

function updateMetalPreview() {
    if (
        !marketPrices.gold ||
        !marketPrices.silver
    ) {
        metalValuePreview.textContent =
            "Metal prices are not currently available. Load live prices or enter manual prices to calculate your metal values and Nisab.";
        return;
    }

    const goldInput = Number($("goldGrams").value) || 0;
    const silverInput = Number($("silverGrams").value) || 0;
    const purity = Number($("goldPurity").value) || 24;

    if (
        goldInput < 0 ||
        silverInput < 0 ||
        !Number.isFinite(goldInput) ||
        !Number.isFinite(silverInput)
    ) {
        metalValuePreview.textContent =
            "Enter valid non-negative metal weights.";
        return;
    }

    const goldValue =
        goldInput * (purity / 24) * marketPrices.gold;

    const silverValue =
        silverInput * marketPrices.silver;

    metalValuePreview.textContent =
        `Estimated gold value: ${formatMoney(goldValue)}. ` +
        `Estimated silver value: ${formatMoney(silverValue)}.`;
}


[
    "goldGrams",
    "goldPurity",
    "silverGrams"
].forEach((id) => {
    $(id).addEventListener("input", updateMetalPreview);
    $(id).addEventListener("change", updateMetalPreview);
});


/* =========================================
   MAIN ZAKAT CALCULATION
========================================= */

function calculateZakat() {
    try {
        if (
            !marketPrices.gold ||
            !marketPrices.silver ||
            marketPrices.gold <= 0 ||
            marketPrices.silver <= 0
        ) {
            throw new Error(
                "Current gold and silver prices are required to calculate the Nisab threshold. Please wait for live prices or enter manual prices."
            );
        }

        const cash = readAmount("cash");
        const bank = readAmount("bank");
        const mobileMoney = readAmount("mobileMoney");
        const otherSavings = readAmount("otherSavings");

        const investments = readAmount("investments");
        const businessStock = readAmount("businessStock");
        const receivables = readAmount("receivables");

        const debts = readAmount("debts");

        const metals = calculateMetalValues();

        const totalAssets =
            cash +
            bank +
            mobileMoney +
            otherSavings +
            metals.goldValue +
            metals.silverValue +
            investments +
            businessStock +
            receivables;

        const netWealth = Math.max(0, totalAssets - debts);

        const nisabStandard = getSelectedNisabStandard();
        const weights = getNisabWeights();

        let nisabAmount;

        if (nisabStandard === "gold") {
            nisabAmount = weights.gold * marketPrices.gold;
        } else {
            nisabAmount = weights.silver * marketPrices.silver;
        }

        const meetsNisab = netWealth >= nisabAmount;

        const lunarYearCompleted = $("lunarYear").checked;

        const zakatDue = meetsNisab && lunarYearCompleted;

        const zakatAmount = zakatDue
            ? netWealth * 0.025
            : 0;

        displayResults({
            totalAssets,
            debts,
            netWealth,
            nisabAmount,
            meetsNisab,
            lunarYearCompleted,
            zakatDue,
            zakatAmount,
            nisabStandard
        });

    } catch (error) {
        alert(error.message || "Please check your entries and try again.");
    }
}


/* =========================================
   DISPLAY RESULTS
========================================= */

function displayResults(data) {
    $("totalAssets").textContent =
        formatMoney(data.totalAssets);

    $("totalDebts").textContent =
        formatMoney(data.debts);

    $("netWealth").textContent =
        formatMoney(data.netWealth);

    $("nisabAmount").textContent =
        formatMoney(data.nisabAmount);

    $("zakatAmount").textContent =
        formatMoney(data.zakatAmount);

    $("breakdownZakat").textContent =
        formatMoney(data.zakatAmount);

    const status = $("resultStatus");
    const message = $("resultMessage");
    const caveat = $("resultCaveat");

    if (!data.meetsNisab) {
        status.textContent = "Nisab not reached";

        message.textContent =
            "Based on the information entered, your net eligible wealth is below the selected Nisab threshold. This calculation does not indicate Zakat due under this method.";

        caveat.textContent =
            "Your net eligible wealth is below the selected threshold. Check that your asset values, debts, and chosen Nisab standard are correct.";
    } else if (!data.lunarYearCompleted) {
        status.textContent = "Nisab reached";

        message.textContent =
            "Your net eligible wealth meets the selected Nisab threshold. You have not confirmed completion of the lunar-year condition.";

        caveat.textContent =
            "The calculator has not included a Zakat payment because the lunar-year box was not ticked. Confirm whether the Hawl condition applies to your circumstances and when it was completed.";
    } else {
        status.textContent = "Zakat estimate ready";

        message.textContent =
            "Your entered net eligible wealth meets the selected Nisab threshold, and you confirmed that the applicable lunar year has been completed.";

        caveat.textContent =
            "This estimate applies 2.5% to the net eligible wealth entered. It assumes the assets and deductions were correctly classified. Other Zakat categories and scholarly differences may require a separate calculation.";
    }

    resultsSection.hidden = false;

    resultsSection.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}


calculateButton.addEventListener("click", calculateZakat);


/* =========================================
   RESET CALCULATOR
========================================= */

resetButton.addEventListener("click", () => {
    const fields = [
        "cash",
        "bank",
        "mobileMoney",
        "otherSavings",
        "goldGrams",
        "silverGrams",
        "investments",
        "businessStock",
        "receivables",
        "debts"
    ];

    fields.forEach((id) => {
        $(id).value = "";
        $(id).setCustomValidity("");
    });

    $("goldPurity").value = "24";
    $("lunarYear").checked = false;

    document.querySelector(
        'input[name="nisabStandard"][value="silver"]'
    ).checked = true;

    nisabMethod.value = "iqranix";

    resultsSection.hidden = true;

    updateNisabLabels();
    updateMetalPreview();

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
});


/* =========================================
   INITIALISE
========================================= */

function initialiseZakatCalculator() {
    currentCurrency = currencySelect.value || "KES";

    updateNisabLabels();
    fetchMetalPrices();
}

initialiseZakatCalculator();
