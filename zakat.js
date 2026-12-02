
"use strict";

/* =========================================================
   IQRANIX — ZAKAT CALCULATOR
   ========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    const $ = (id) => document.getElementById(id);

    const currencySelect = $("currencySelect");
    const calculateButton = $("calculateButton");
    const resetButton = $("resetButton");
    const resultsSection = $("resultsSection");

    const wealthFields = [
        "cash",
        "bank",
        "mobileMoney",
        "otherSavings",
        "investments",
        "businessStock",
        "receivables"
    ];

    const numericFields = [
        ...wealthFields,
        "goldGrams",
        "goldPrice",
        "silverGrams",
        "silverPrice",
        "debts"
    ];

    const currencyLocales = {
        KES: "en-KE",
        USD: "en-US",
        GBP: "en-GB",
        EUR: "de-DE",
        SAR: "en-SA"
    };

    /* -----------------------------------------------------
       BASIC HELPERS
       ----------------------------------------------------- */

    function number(id) {
        const input = $(id);

        if (!input || input.value.trim() === "") {
            return 0;
        }

        const value = Number(input.value);

        return Number.isFinite(value) ? value : 0;
    }

    function currency() {
        return currencySelect.value;
    }

    function money(amount) {
        try {
            return new Intl.NumberFormat(
                currencyLocales[currency()] || "en",
                {
                    style: "currency",
                    currency: currency(),
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                }
            ).format(amount);

        } catch {
            return `${currency()} ${amount.toFixed(2)}`;
        }
    }

    function selectedNisab() {
        return document.querySelector(
            'input[name="nisabStandard"]:checked'
        )?.value || "silver";
    }

    function showMessage(message, warning = false) {
        const box = $("resultMessage");

        box.textContent = message;
        box.classList.toggle("warning", warning);
    }

    function hideResults() {
        resultsSection.hidden = true;
    }

    /* -----------------------------------------------------
       CURRENCY SELECTOR
       ----------------------------------------------------- */

    function updateCurrencyLabels() {
        document.querySelectorAll(".currency-prefix").forEach(element => {
            element.textContent = currency();
        });
    }

    currencySelect.addEventListener("change", () => {
        updateCurrencyLabels();
        hideResults();
    });

    /* -----------------------------------------------------
       VALIDATION
       ----------------------------------------------------- */

    function validateInputs() {

        for (const id of numericFields) {

            const input = $(id);

            if (!input) continue;

            if (input.value.trim() === "") continue;

            const value = Number(input.value);

            if (!Number.isFinite(value) || value < 0) {
                input.focus();

                return "Please enter valid amounts. Negative values are not allowed.";
            }
        }

        const goldGrams = number("goldGrams");
        const silverGrams = number("silverGrams");

        const goldPrice = number("goldPrice");
        const silverPrice = number("silverPrice");

        if (goldGrams > 0 && goldPrice <= 0) {
            $("goldPrice").focus();

            return "Please enter the current 24K gold price per gram.";
        }

        if (silverGrams > 0 && silverPrice <= 0) {
            $("silverPrice").focus();

            return "Please enter the current pure silver price per gram.";
        }

        if (selectedNisab() === "gold" && goldPrice <= 0) {
            $("goldPrice").focus();

            return "Enter the current 24K gold price to calculate the gold Nisab.";
        }

        if (selectedNisab() === "silver" && silverPrice <= 0) {
            $("silverPrice").focus();

            return "Enter the current pure silver price to calculate the silver Nisab.";
        }

        const purity = number("goldPurity");

        if (purity <= 0 || purity > 24) {
            $("goldPurity").focus();

            return "Please select a valid gold purity.";
        }

        return null;
    }

    /* -----------------------------------------------------
       DISPLAY VALIDATION ERRORS
       ----------------------------------------------------- */

    function displayError(message) {

        resultsSection.hidden = false;

        $("zakatAmount").textContent = "—";
        $("resultStatus").textContent = "Calculation needs attention.";

        $("totalAssets").textContent = "—";
        $("totalDebts").textContent = "—";
        $("netWealth").textContent = "—";
        $("nisabAmount").textContent = "—";

        showMessage(message, true);

        resultsSection.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    /* -----------------------------------------------------
       GOLD CALCULATION
       ----------------------------------------------------- */

    function calculateGoldValue() {

        const grams = number("goldGrams");
        const purity = number("goldPurity");
        const price24K = number("goldPrice");

        const pureGoldWeight = grams * (purity / 24);

        return {
            pureGoldWeight,
            value: pureGoldWeight * price24K
        };
    }

    /* -----------------------------------------------------
       SILVER CALCULATION
       ----------------------------------------------------- */

    function calculateSilverValue() {

        const grams = number("silverGrams");
        const price = number("silverPrice");

        return grams * price;
    }

    /* -----------------------------------------------------
       MAIN CALCULATION
       ----------------------------------------------------- */

    function calculateZakat() {

        const error = validateInputs();

        if (error) {
            displayError(error);
            return;
        }

        // 1. Cash and eligible financial assets

        let financialAssets = 0;

        wealthFields.forEach(id => {
            financialAssets += number(id);
        });

        // 2. Gold

        const gold = calculateGoldValue();

        // 3. Silver

        const silverValue = calculateSilverValue();

        // 4. Total eligible assets

        const totalAssets =
            financialAssets +
            gold.value +
            silverValue;

        // 5. Eligible debts

        const debts = number("debts");

        // 6. Net wealth

        const netWealth = Math.max(
            0,
            totalAssets - debts
        );

        // 7. Nisab

        const standard = selectedNisab();

        let nisabValue = 0;

        if (standard === "gold") {
            nisabValue = 87.48 * number("goldPrice");
        } else {
            nisabValue = 612.36 * number("silverPrice");
        }

        // 8. Nisab eligibility

        const reachesNisab = netWealth >= nisabValue;

        // 9. Lunar year confirmation

        const lunarYearCompleted = $("lunarYear").checked;

        // 10. Estimated Zakat

        let zakatDue = 0;

        if (reachesNisab && lunarYearCompleted) {
            zakatDue = netWealth * 0.025;
        }

        // 11. Display results

        $("totalAssets").textContent = money(totalAssets);
        $("totalDebts").textContent = money(debts);
        $("netWealth").textContent = money(netWealth);
        $("nisabAmount").textContent = money(nisabValue);
        $("zakatAmount").textContent = money(zakatDue);

        // 12. Result explanation

        if (!reachesNisab) {

            $("resultStatus").textContent =
                "Your entered net wealth is below the selected Nisab.";

            showMessage(
                "Based on your entries, your net wealth has not reached the selected Nisab threshold. This is an estimate; please check your circumstances and the scholarly standard you follow."
            );

        } else if (!lunarYearCompleted) {

            $("resultStatus").textContent =
                "Your net wealth reaches Nisab, but the lunar year has not been confirmed.";

            showMessage(
                "Your entered wealth reaches Nisab. You have not confirmed that the applicable lunar year has passed. Check your Zakat date and circumstances with a qualified scholar.",
                true
            );

        } else {

            $("resultStatus").textContent =
                "Your entered wealth reaches Nisab and you confirmed completion of the lunar year.";

            showMessage(
                "Your estimated Zakat is 2.5% of your net entered wealth. Please verify the asset categories, deductions and applicable religious conditions with a qualified scholar."
            );
        }

        resultsSection.hidden = false;

        resultsSection.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });
    }

    /* -----------------------------------------------------
       RESET
       ----------------------------------------------------- */

    function resetCalculator() {

        numericFields.forEach(id => {
            $(id).value = "";
        });

        $("goldPurity").value = "22";

        $("lunarYear").checked = false;

        document.querySelector(
            'input[name="nisabStandard"][value="silver"]'
        ).checked = true;

        currencySelect.value = "KES";

        updateCurrencyLabels();

        hideResults();

        window.scrollTo({
            top: 0,
            behavior: "smooth"
        });
    }

    /* -----------------------------------------------------
       EVENT LISTENERS
       ----------------------------------------------------- */

    calculateButton.addEventListener("click", calculateZakat);

    resetButton.addEventListener("click", resetCalculator);

    document.querySelectorAll(
        ".assets-panel input, .assets-panel select, .nisab-option input, #lunarYear"
    ).forEach(input => {

        input.addEventListener("input", hideResults);
        input.addEventListener("change", hideResults);

    });

    /* -----------------------------------------------------
       INITIALISE
       ----------------------------------------------------- */

    updateCurrencyLabels();

    console.log("IQRANIX Zakat Calculator initialized.");

});
