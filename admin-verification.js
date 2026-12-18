
/* ============================================================
   IQRANIX — ADMINISTRATOR VERIFICATION
   File: admin-verification.js
   Firebase SDK: 12.17.1

   Secure Cloudflare Worker integration
============================================================ */

import { auth } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const CONFIG = {
    API_BASE: "https://iqranix-admin-verification.athmanbilal16.workers.dev",
    LOGIN_PAGE: "login.html"
};


/* ============================================================
   ELEMENTS
============================================================ */

const $ = (id) => document.getElementById(id);

const elements = {
    searchInput: $("memberSearchInput"),
    searchButton: $("memberSearchButton"),
    searchStatus: $("searchStatus"),
    resultSection: $("memberResultSection"),
    emptyState: $("adminEmptyState"),
    avatar: $("adminMemberAvatar"),
    avatarFallback: $("adminMemberAvatarFallback"),
    name: $("adminMemberName"),
    username: $("adminMemberUsername"),
    uid: $("adminMemberUid"),
    verifiedBadge: $("adminVerifiedBadge"),
    verificationStatus: $("adminVerificationStatus"),
    verificationIndicator: $("verificationStatusIndicator"),
    grantButton: $("grantVerificationButton"),
    revokeButton: $("revokeVerificationButton"),
    actionStatus: $("adminActionStatus"),
    confirmOverlay: $("verificationConfirmOverlay"),
    confirmTitle: $("confirmTitle"),
    confirmMessage: $("confirmMessage"),
    confirmButton: $("confirmVerificationButton"),
    cancelButton: $("cancelVerificationButton")
};


/* ============================================================
   STATE
============================================================ */

let currentAdmin = null;
let selectedMember = null;
let pendingVerificationValue = null;
let requestInProgress = false;


/* ============================================================
   HELPERS
============================================================ */

function showElement(element) {
    if (element) element.hidden = false;
}

function hideElement(element) {
    if (element) element.hidden = true;
}

function showSearchMessage(message) {
    if (!elements.searchStatus) return;

    elements.searchStatus.textContent = message;
    showElement(elements.searchStatus);
}

function hideSearchMessage() {
    hideElement(elements.searchStatus);
}

function showActionMessage(message, isError = false) {
    if (!elements.actionStatus) return;

    elements.actionStatus.textContent = message;

    elements.actionStatus.style.color = isError
        ? "#B83D47"
        : "#137A59";

    elements.actionStatus.style.background = isError
        ? "#FFF0F0"
        : "#EAF7F1";

    showElement(elements.actionStatus);
}

function clearActionMessage() {
    hideElement(elements.actionStatus);
}

function setButtonLoading(button, loading, originalText) {
    if (!button) return;

    button.disabled = loading;
    button.style.opacity = loading ? "0.65" : "1";
    button.style.cursor = loading ? "wait" : "pointer";

    if (loading) {
        button.dataset.originalText = button.textContent;
        button.textContent = "Please wait...";
    } else {
        button.textContent =
            button.dataset.originalText || originalText;
    }
}

function normalizeUsername(value) {
    return String(value || "")
        .trim()
        .replace(/^@+/, "")
        .toLowerCase();
}

function validUsername(username) {
    return /^[a-z0-9_]{3,20}$/.test(username);
}


/* ============================================================
   AUTHENTICATED WORKER REQUEST
============================================================ */

async function adminRequest(path, options = {}) {

    if (!currentAdmin) {
        throw new Error(
            "You must sign in before accessing administration."
        );
    }

    if (!CONFIG.API_BASE) {
        throw new Error(
            "Administrator Worker URL is missing."
        );
    }

    const token = await currentAdmin.getIdToken();

    let response;

    try {
        response = await fetch(
            `${CONFIG.API_BASE.replace(/\/$/, "")}${path}`,
            {
                method: options.method || "GET",

                headers: {
                    "Authorization": `Bearer ${token}`,
                    "Content-Type": "application/json"
                },

                body: options.body
                    ? JSON.stringify(options.body)
                    : undefined
            }
        );
    } catch (error) {
        throw new Error(
            "Unable to connect to the IQRANIX administrator server. Check the Worker deployment and connection."
        );
    }

    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error(
            "The administrator server returned an invalid response."
        );
    }

    if (!response.ok || result.success !== true) {
        throw new Error(
            result.error ||
            result.message ||
            `Administrator request failed (${response.status}).`
        );
    }

    return result;
}


/* ============================================================
   AVATAR
============================================================ */

function renderAvatar(photoURL, displayName) {

    if (!elements.avatar || !elements.avatarFallback) return;

    const fallbackLetter =
        String(displayName || "?")
            .trim()
            .charAt(0)
            .toUpperCase() || "?";

    elements.avatarFallback.textContent = fallbackLetter;

    hideElement(elements.avatar);
    showElement(elements.avatarFallback);

    if (!photoURL) return;

    let safeURL;

    try {
        safeURL = new URL(photoURL);
    } catch {
        return;
    }

    if (safeURL.protocol !== "https:") return;

    elements.avatar.onload = () => {
        showElement(elements.avatar);
        hideElement(elements.avatarFallback);
    };

    elements.avatar.onerror = () => {
        hideElement(elements.avatar);
        showElement(elements.avatarFallback);
    };

    elements.avatar.src = safeURL.href;
}


/* ============================================================
   VERIFICATION STATUS
============================================================ */

function renderVerificationStatus(verified) {

    const isVerified = verified === true;

    if (elements.verifiedBadge) {
        elements.verifiedBadge.hidden = !isVerified;
    }

    if (elements.verificationStatus) {
        elements.verificationStatus.textContent = isVerified
            ? "This account is officially verified."
            : "This account is not verified.";
    }

    if (elements.verificationIndicator) {
        elements.verificationIndicator.textContent = isVerified
            ? "Verified"
            : "Not verified";

        elements.verificationIndicator.classList.toggle(
            "is-verified",
            isVerified
        );
    }

    if (elements.grantButton) {
        elements.grantButton.hidden = isVerified;
    }

    if (elements.revokeButton) {
        elements.revokeButton.hidden = !isVerified;
    }
}


/* ============================================================
   DISPLAY MEMBER
============================================================ */

function displayMember(member) {

    if (!member || !member.uid) {
        throw new Error(
            "The server returned incomplete member data."
        );
    }

    selectedMember = {
        uid: String(member.uid),

        displayName: String(
            member.displayName ||
            member.name ||
            "IQRANIX Member"
        ),

        username: normalizeUsername(member.username),

        photoURL: String(
            member.photoURL ||
            member.photoUrl ||
            ""
        ),

        verified: member.verified === true
    };

    if (elements.name) {
        elements.name.textContent = selectedMember.displayName;
    }

    if (elements.username) {
        elements.username.textContent =
            `@${selectedMember.username}`;
    }

    if (elements.uid) {
        elements.uid.textContent =
            `Account ID: ${selectedMember.uid}`;
    }

    renderAvatar(
        selectedMember.photoURL,
        selectedMember.displayName
    );

    renderVerificationStatus(selectedMember.verified);

    showElement(elements.resultSection);
    hideElement(elements.emptyState);

    clearActionMessage();
}


/* ============================================================
   CLEAR MEMBER
============================================================ */

function clearMember() {

    selectedMember = null;

    hideElement(elements.resultSection);
    showElement(elements.emptyState);

    if (elements.avatar) {
        elements.avatar.removeAttribute("src");
        hideElement(elements.avatar);
    }

    if (elements.avatarFallback) {
        elements.avatarFallback.textContent = "?";
        showElement(elements.avatarFallback);
    }
}


/* ============================================================
   SEARCH MEMBER
============================================================ */

async function searchMember() {

    if (requestInProgress) return;

    const username = normalizeUsername(
        elements.searchInput?.value
    );

    clearActionMessage();

    if (!username) {
        showSearchMessage(
            "Enter a username to search for a member."
        );
        return;
    }

    if (!validUsername(username)) {
        showSearchMessage(
            "Enter a valid username containing 3–20 letters, numbers or underscores."
        );
        return;
    }

    requestInProgress = true;

    setButtonLoading(
        elements.searchButton,
        true,
        "Search"
    );

    clearMember();
    hideSearchMessage();

    try {

        const result = await adminRequest(
            `/admin/search-member?username=${encodeURIComponent(username)}`
        );

        if (!result.member) {
            throw new Error(
                "No member was found with that username."
            );
        }

        displayMember(result.member);

        showSearchMessage(
            "Member account found successfully."
        );

    } catch (error) {

        clearMember();

        showSearchMessage(
            error.message ||
            "Unable to search for this member."
        );

    } finally {

        requestInProgress = false;

        setButtonLoading(
            elements.searchButton,
            false,
            "Search"
        );
    }
}


/* ============================================================
   CONFIRMATION DIALOG
============================================================ */

function openConfirmation(verified) {

    if (!selectedMember) return;

    pendingVerificationValue = verified;

    const granting = verified === true;

    if (elements.confirmTitle) {
        elements.confirmTitle.textContent = granting
            ? "Grant verification?"
            : "Revoke verification?";
    }

    if (elements.confirmMessage) {
        elements.confirmMessage.textContent = granting

            ? `You are about to grant the official IQRANIX verified badge to @${selectedMember.username}. Continue only if this account has been approved.`

            : `You are about to remove the IQRANIX verified badge from @${selectedMember.username}.`;
    }

    if (elements.confirmButton) {
        elements.confirmButton.textContent = granting
            ? "Grant badge"
            : "Revoke badge";

        elements.confirmButton.style.background = granting
            ? "#E8CC91"
            : "#F3D9DA";
    }

    showElement(elements.confirmOverlay);
}


function closeConfirmation() {

    hideElement(elements.confirmOverlay);

    pendingVerificationValue = null;
}


/* ============================================================
   CHANGE VERIFICATION
============================================================ */

async function changeVerification() {

    if (requestInProgress) return;
    if (!selectedMember) return;

    if (typeof pendingVerificationValue !== "boolean") return;

    const uid = selectedMember.uid;
    const verified = pendingVerificationValue;

    requestInProgress = true;

    if (elements.confirmButton) {
        elements.confirmButton.disabled = true;
        elements.confirmButton.textContent = "Processing...";
    }

    if (elements.cancelButton) {
        elements.cancelButton.disabled = true;
    }

    try {

        const result = await adminRequest(
            "/admin/set-verification",
            {
                method: "POST",
                body: {
                    uid,
                    verified
                }
            }
        );

        // Worker currently returns uid, username,
        // verified and auditLogged at the top level.

        if (result.uid !== uid ||
            result.verified !== verified) {
            throw new Error(
                "The server returned an unexpected verification result."
            );
        }

        selectedMember.verified = result.verified;

        renderVerificationStatus(selectedMember.verified);

        closeConfirmation();

        showActionMessage(
            selectedMember.verified
                ? `@${selectedMember.username} is now IQRANIX verified.`
                : `Verification has been revoked for @${selectedMember.username}.`
        );

        if (result.auditLogged === false) {
            showActionMessage(
                "Verification was updated, but the audit log could not be saved. Please check the Worker logs.",
                true
            );
        }

    } catch (error) {

        showActionMessage(
            error.message ||
            "Unable to update verification.",
            true
        );

    } finally {

        requestInProgress = false;

        if (elements.confirmButton) {
            elements.confirmButton.disabled = false;
            elements.confirmButton.textContent =
                pendingVerificationValue === false
                    ? "Revoke badge"
                    : "Grant badge";
        }

        if (elements.cancelButton) {
            elements.cancelButton.disabled = false;
        }
    }
}


/* ============================================================
   EVENT LISTENERS
============================================================ */

elements.searchButton?.addEventListener(
    "click",
    searchMember
);

elements.searchInput?.addEventListener(
    "keydown",
    (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            searchMember();
        }
    }
);

elements.grantButton?.addEventListener(
    "click",
    () => openConfirmation(true)
);

elements.revokeButton?.addEventListener(
    "click",
    () => openConfirmation(false)
);

elements.confirmButton?.addEventListener(
    "click",
    changeVerification
);

elements.cancelButton?.addEventListener(
    "click",
    closeConfirmation
);

elements.confirmOverlay?.addEventListener(
    "click",
    (event) => {
        if (
            event.target === elements.confirmOverlay &&
            !requestInProgress
        ) {
            closeConfirmation();
        }
    }
);

document.addEventListener(
    "keydown",
    (event) => {
        if (
            event.key === "Escape" &&
            elements.confirmOverlay &&
            !elements.confirmOverlay.hidden &&
            !requestInProgress
        ) {
            closeConfirmation();
        }
    }
);


/* ============================================================
   AUTHENTICATION INITIALIZATION
============================================================ */

onAuthStateChanged(auth, (user) => {

    if (!user) {

        currentAdmin = null;

        const redirect = encodeURIComponent(
            "admin-verification.html"
        );

        window.location.replace(
            `${CONFIG.LOGIN_PAGE}?redirect=${redirect}`
        );

        return;
    }

    currentAdmin = user;

    showSearchMessage(
        "Signed in. Administrator authorization will be checked by the secure server."
    );
});


/* ============================================================
   END
============================================================ */
