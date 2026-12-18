
/* ============================================================
   IQRANIX — ADMINISTRATOR VERIFICATION
   File: admin-verification.js

   Firebase Authentication + Secure Worker API

   Features:
   - Administrator authentication check
   - Search members by username
   - Display member profile information
   - Display current verification status
   - Grant verification
   - Revoke verification
   - Confirmation dialog
   - Secure backend requests
   - No direct browser-side Firestore writes

   IMPORTANT:
   The Cloudflare Worker must independently authorize
   every request before performing an operation.
============================================================ */

import { auth } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


/* ============================================================
   CONFIGURATION
============================================================ */

const CONFIG = {

    /*
       Replace this with your actual administrator
       Cloudflare Worker URL when we create the Worker.

       Example:
       https://iqranix-admin-api.YOUR-SUBDOMAIN.workers.dev
    */

    API_BASE: "https://iqranix-admin-verification.athmanbilal16.workers.dev"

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

    if (!element) return;

    element.hidden = false;

}


function hideElement(element) {

    if (!element) return;

    element.hidden = true;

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
   AUTHENTICATED BACKEND REQUEST
============================================================ */

async function adminRequest(path, options = {}) {

    if (!currentAdmin) {

        throw new Error(
            "You must sign in before accessing administration."
        );

    }

    if (
        !CONFIG.API_BASE ||
        CONFIG.API_BASE.includes("YOUR-ADMIN-WORKER-URL")
    ) {

        throw new Error(
            "Administrator backend is not configured yet. " +
            "We must deploy the secure IQRANIX Worker first."
        );

    }

    const token = await currentAdmin.getIdToken();

    const response = await fetch(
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
            result.message ||
            "The administrator request could not be completed."
        );

    }

    return result;

}


/* ============================================================
   DISPLAY MEMBER AVATAR
============================================================ */

function renderAvatar(photoURL, displayName) {

    if (!elements.avatar || !elements.avatarFallback) return;

    const fallbackLetter =
        String(displayName || "?").trim().charAt(0).toUpperCase() || "?";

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
   RENDER VERIFICATION STATUS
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

        hideElement(elements.grantButton);

        if (!isVerified) {

            showElement(elements.grantButton);

        }

    }

    if (elements.revokeButton) {

        hideElement(elements.revokeButton);

        if (isVerified) {

            showElement(elements.revokeButton);

        }

    }

}


/* ============================================================
   DISPLAY MEMBER
============================================================ */

function displayMember(member) {

    if (!member || !member.uid) {

        throw new Error("The server returned incomplete member data.");

    }

    selectedMember = {

        uid: String(member.uid),

        displayName: String(
            member.displayName || member.name || "IQRANIX Member"
        ),

        username: normalizeUsername(member.username),

        photoURL: String(member.photoURL || member.photoUrl || ""),

        verified: member.verified === true

    };

    elements.name.textContent = selectedMember.displayName;

    elements.username.textContent =
        `@${selectedMember.username}`;

    elements.uid.textContent =
        `Account ID: ${selectedMember.uid}`;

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

        /*
           The Worker must:
           1. Verify the Firebase ID token.
           2. Check the administrator allowlist.
           3. Search Firestore securely.
           4. Return only the requested member's public fields.
        */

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
            error.message || "Unable to search for this member."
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

    elements.confirmTitle.textContent = granting
        ? "Grant verification?"
        : "Revoke verification?";

    elements.confirmMessage.textContent = granting

        ? `You are about to grant the official IQRANIX verified badge to @${selectedMember.username}. Continue only if this account has been approved.`

        : `You are about to remove the IQRANIX verified badge from @${selectedMember.username}. This change will affect all connected IQRANIX surfaces.`;

    elements.confirmButton.textContent = granting
        ? "Grant badge"
        : "Revoke badge";

    elements.confirmButton.style.background = granting
        ? "#E8CC91"
        : "#F3D9DA";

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

    elements.confirmButton.disabled = true;

    elements.confirmButton.textContent = "Processing...";

    elements.cancelButton.disabled = true;

    try {

        /*
           The Worker must:
           1. Validate the Firebase ID token.
           2. Verify this administrator is authorized.
           3. Validate the target UID.
           4. Update users/{uid}.verified.
           5. Record an audit entry.
           6. Return the updated member status.

           The Worker must NOT trust a client-provided admin flag.
        */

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

        if (
            result.member &&
            result.member.uid === uid
        ) {

            selectedMember.verified =
                result.member.verified === true;

        } else {

            selectedMember.verified = verified;

        }

        renderVerificationStatus(selectedMember.verified);

        closeConfirmation();

        showActionMessage(
            selectedMember.verified
                ? `@${selectedMember.username} is now IQRANIX verified.`
                : `Verification has been revoked for @${selectedMember.username}.`
        );

    } catch (error) {

        showActionMessage(
            error.message || "Unable to update verification.",
            true
        );

    } finally {

        requestInProgress = false;

        elements.confirmButton.disabled = false;

        elements.cancelButton.disabled = false;

        elements.confirmButton.textContent =
            pendingVerificationValue === false
                ? "Revoke badge"
                : "Grant badge";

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

        if (event.target === elements.confirmOverlay) {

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

onAuthStateChanged(auth, async (user) => {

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

    /*
       IMPORTANT:

       Firebase sign-in alone does NOT make someone
       an administrator.

       The Worker independently checks authorization
       before allowing any administrator operation.
    */

    showSearchMessage(
        "Signed in. Administrator authorization will be checked by the secure server."
    );

});


/* ============================================================
   END
============================================================ */
