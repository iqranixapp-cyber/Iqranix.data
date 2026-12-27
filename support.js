(function () {
    "use strict";
    const API = "https://iqranix-support-payments.athmanbilal16.workers.dev";
    const custom = document.getElementById("customAmount");
    const emailInput = document.getElementById("supportEmail");
    const display = document.getElementById("selectedAmount");
    const status = document.getElementById("paymentStatus");
    const continueButton = document.getElementById("continueButton");
    let selected = 0, busy = false;

    function formatAmount(value) {
        return new Intl.NumberFormat(undefined, {style:"currency",currency:"KES",minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
    }
    function showAmount() { display.textContent = selected > 0 ? formatAmount(selected) : "—"; }
    function setStatus(message, type) { status.textContent = message; status.dataset.state = type || "info"; }
    function validAmount() {
        const raw = custom.value.trim(), value = Number(raw);
        return raw && Number.isFinite(value) && value >= 3 && value <= 10000 ? Math.round(value * 100) / 100 : 0;
    }

    custom.addEventListener("input", function () {
        selected = validAmount(); showAmount();
        setStatus(selected ? "Your one-time KES contribution is ready for secure checkout." : "Enter an amount between KES 3 and KES 10,000.");
    });

    async function verifyReturn() {
        const params = new URLSearchParams(location.search);
        const reference = params.get("reference") || params.get("trxref");
        if (!reference) return;
        continueButton.disabled = true;
        setStatus("Checking your payment securely with Paystack…");
        try {
            const response = await fetch(API + "/verify", {
                method:"POST", headers:{"Content-Type":"application/json"},
                body:JSON.stringify({reference})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || "We could not verify this transaction yet.");
            if (result.paid) setStatus("Payment verified successfully. JazakAllahu Khairan for supporting IQRANIX.", "success");
            else setStatus("This transaction is not confirmed as paid. No successful contribution has been recorded.", "warning");
        } catch (error) {
            setStatus(error.message || "Verification could not be completed. Please try again shortly.", "error");
        } finally {
            continueButton.disabled = false;
            history.replaceState({}, document.title, location.pathname + location.hash);
        }
    }

    continueButton.addEventListener("click", async function () {
        if (busy) return;
        const email = emailInput.value.trim().toLowerCase();
        selected = validAmount(); showAmount();
        if (!emailInput.checkValidity() || !email) { setStatus("Please enter a valid email address."); emailInput.focus(); return; }
        if (!selected) { setStatus("Please enter an amount between KES 3 and KES 10,000."); custom.focus(); return; }

        busy = true; continueButton.disabled = true; continueButton.setAttribute("aria-busy","true");
        setStatus("Preparing secure Paystack checkout…");
        try {
            const response = await fetch(API + "/initialize", {
                method:"POST", headers:{"Content-Type":"application/json"},
                body:JSON.stringify({email,amount:selected,currency:"KES"})
            });
            const result = await response.json();
            if (!response.ok || !result.success) throw new Error(result.error || "Could not start checkout. Please try again.");
            if (result.accessCode && typeof window.PaystackPop === "function") {
                setStatus("Opening secure Paystack popup…");
                const popup = new window.PaystackPop();
                popup.resumeTransaction(result.accessCode);
            } else if (result.authorizationUrl) {
                setStatus("Opening Paystack checkout page…");
                location.assign(result.authorizationUrl);
            } else {
                throw new Error("Paystack did not return a checkout code. Please try again.");
            }
        } catch (error) {
            setStatus(error.message || "Checkout could not be started. Please try again.", "error");
            busy = false; continueButton.disabled = false; continueButton.removeAttribute("aria-busy");
        }
    });

    document.getElementById("year").textContent = String(new Date().getFullYear());
    showAmount(); verifyReturn();
})();