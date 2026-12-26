(function () {
    "use strict";
    var custom = document.getElementById("customAmount");
    var display = document.getElementById("selectedAmount");
    var status = document.getElementById("paymentStatus");
    var continueButton = document.getElementById("continueButton");
    var selected = 0;

    function formatAmount(value) {
        return Math.floor(value).toLocaleString(undefined, { maximumFractionDigits: 0 });
    }
    function showAmount() {
        display.textContent = selected > 0 ? formatAmount(selected) : "—";
    }
    custom.addEventListener("input", function () {
        var raw = custom.value.trim();
        var value = Number(raw);
        if (raw && Number.isFinite(value) && value >= 1 && value <= 1000000) {
            selected = Math.floor(value);
            showAmount();
            status.textContent = "Your contribution amount is ready. Secure checkout will be connected in the next setup step.";
        } else {
            selected = 0;
            showAmount();
            status.textContent = raw ? "Please enter a valid amount greater than zero." : "Enter any amount you feel comfortable contributing.";
        }
    });
    continueButton.addEventListener("click", function () {
        var raw = custom.value.trim();
        var value = Number(raw);
        if (!raw || !Number.isFinite(value) || value < 1 || value > 1000000) {
            status.textContent = "Please enter a valid contribution amount to continue.";
            custom.focus();
            return;
        }
        selected = Math.floor(value);
        showAmount();
        status.textContent = "This is a preview only. No payment has been initiated or collected. Secure Paystack checkout will be added after the authorised project payment account is ready.";
    });
    document.getElementById("year").textContent = String(new Date().getFullYear());
    showAmount();
})();