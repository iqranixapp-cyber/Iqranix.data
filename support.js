(function () {
    "use strict";
    var buttons = Array.from(document.querySelectorAll(".amounts button"));
    var custom = document.getElementById("customAmount");
    var display = document.getElementById("selectedAmount");
    var status = document.getElementById("paymentStatus");
    var selected = 250;

    function money(value) {
        return "KES " + Math.floor(value).toLocaleString("en-KE");
    }
    function show() {
        display.textContent = money(selected);
    }
    buttons.forEach(function (button) {
        button.addEventListener("click", function () {
            selected = Number(button.dataset.amount);
            custom.value = "";
            buttons.forEach(function (item) {
                var active = item === button;
                item.classList.toggle("active", active);
                item.setAttribute("aria-pressed", String(active));
            });
            show();
            status.textContent = "Amount selected. Paystack checkout will be connected in the next setup step.";
        });
    });
    custom.addEventListener("input", function () {
        var value = Number(custom.value);
        buttons.forEach(function (button) {
            button.classList.remove("active");
            button.setAttribute("aria-pressed", "false");
        });
        if (custom.value.trim() && Number.isFinite(value) && value >= 1 && value <= 1000000) {
            selected = Math.floor(value);
            show();
            status.textContent = "Custom amount selected. Paystack checkout will be connected in the next setup step.";
        } else {
            display.textContent = "—";
            status.textContent = "Enter a valid amount between KES 1 and KES 1,000,000.";
        }
    });
    document.getElementById("continueButton").addEventListener("click", function () {
        var value = Number(custom.value);
        if (custom.value.trim() && (!Number.isFinite(value) || value < 1 || value > 1000000)) {
            status.textContent = "Please enter a valid amount between KES 1 and KES 1,000,000.";
            custom.focus();
            return;
        }
        status.textContent = "This is the page preview. No payment has been initiated or collected. Secure Paystack checkout will be added after an authorised adult project representative has completed the account setup.";
    });
    document.getElementById("year").textContent = String(new Date().getFullYear());
    show();
})();