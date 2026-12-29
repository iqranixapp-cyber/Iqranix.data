/* =========================================================
   IQRANIX — GLOBAL VERIFICATION SYSTEM

   Canonical source:
   users/{uid}.verified === true

   Features:
   - Live Firestore verification updates
   - Shared listener per user UID
   - Automatically detects dynamically added identities
   - Adds one consistent badge beside the user's name
   - Updates when verification is granted or revoked

   To identify a user's name element, add:
   data-iqranix-user-uid="FIREBASE_UID"

   Files:
   verification.js
   verification.css
========================================================= */

import {
    doc,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import { db } from "./firebase-config.js";


const IQRANIX_VERIFICATION = (() => {

    const SELECTOR = "[data-iqranix-user-uid]";

    // One Firestore listener per UID.
    const userSubscriptions = new Map();

    // Tracks which UID is currently assigned to an element.
    const elementUIDs = new WeakMap();


    /* -----------------------------------------------------
       CREATE THE BADGE
    ----------------------------------------------------- */

    function createBadge() {

        const badge = document.createElement("span");

        badge.className = "iqranix-verified-badge";
        badge.setAttribute("role", "img");
        badge.setAttribute("aria-label", "IQRANIX Verified");
        badge.setAttribute("title", "IQRANIX Verified");
        badge.hidden = true;

        const svg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
        );

        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");

        const path = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
        );

        path.setAttribute("d", "M3.2 8.2 6.4 11.2 12.8 4.8");

        svg.appendChild(path);
        badge.appendChild(svg);

        return badge;
    }


    /* -----------------------------------------------------
       UPDATE BADGE VISIBILITY
    ----------------------------------------------------- */

    function updateElement(element, verified) {

        if (!element || !element.isConnected) return;

        let badge = element.querySelector(
            ":scope > .iqranix-verified-badge"
        );

        if (!badge) {
            badge = createBadge();
            element.appendChild(badge);
        }

        badge.hidden = verified !== true;

        if (verified === true) {
            badge.setAttribute(
                "aria-label",
                "IQRANIX Verified account"
            );

            badge.title = "IQRANIX Verified";
        }
    }


    /* -----------------------------------------------------
       REGISTER A USER ELEMENT
    ----------------------------------------------------- */

    function registerElement(element) {

        if (!(element instanceof HTMLElement)) return;

        const uid = element.dataset.iqranixUserUid?.trim();

        if (!uid) return;

        const previousUID = elementUIDs.get(element);

        if (previousUID === uid) return;

        // Remove this element from its previous UID group.
        if (previousUID) {

            const previousSubscription =
                userSubscriptions.get(previousUID);

            if (previousSubscription) {
                previousSubscription.elements.delete(element);
            }
        }

        elementUIDs.set(element, uid);

        let subscription = userSubscriptions.get(uid);

        if (subscription) {
            subscription.elements.add(element);

            // Immediately apply the most recently known status.
            if (subscription.loaded) {
                updateElement(element, subscription.verified);
            }

            return;
        }

        subscription = {
            elements: new Set([element]),
            verified: false,
            loaded: false,
            unsubscribe: null
        };

        userSubscriptions.set(uid, subscription);

        // Public profile is the canonical display source. Fall back to
        // the legacy user document only while that account is not migrated.
        let fallbackUnsubscribe = null;

        const applyVerificationSnapshot = (snapshot) => {
            const verified =
                snapshot.exists() &&
                snapshot.data()?.verified === true;

            subscription.verified = verified;
            subscription.loaded = true;

            for (const identity of subscription.elements) {
                updateElement(identity, verified);
            }
        };

        const startLegacyFallback = () => {
            if (fallbackUnsubscribe) return;

            fallbackUnsubscribe = onSnapshot(
                doc(db, "users", uid),
                applyVerificationSnapshot,
                (error) => {
                    console.error(
                        "[IQRANIX Verification] Legacy fallback error:",
                        error
                    );
                    applyVerificationSnapshot({ exists: () => false, data: () => ({}) });
                }
            );
        };

        const publicUnsubscribe = onSnapshot(
            doc(db, "publicProfiles", uid),
            (snapshot) => {
                if (snapshot.exists()) {
                    if (fallbackUnsubscribe) {
                        fallbackUnsubscribe();
                        fallbackUnsubscribe = null;
                    }
                    applyVerificationSnapshot(snapshot);
                } else {
                    startLegacyFallback();
                }
            },
            (error) => {
                console.error(
                    "[IQRANIX Verification] Public profile listener error:",
                    error
                );
                startLegacyFallback();
            }
        );

        subscription.unsubscribe = () => {
            publicUnsubscribe();
            if (fallbackUnsubscribe) {
                fallbackUnsubscribe();
                fallbackUnsubscribe = null;
            }
        };
    }


    /* -----------------------------------------------------
       SCAN THE PAGE
    ----------------------------------------------------- */

    function scan(root = document) {

        if (root instanceof HTMLElement && root.matches(SELECTOR)) {
            registerElement(root);
        }

        if (typeof root.querySelectorAll === "function") {
            root.querySelectorAll(SELECTOR).forEach(registerElement);
        }
    }


    /* -----------------------------------------------------
       WATCH DYNAMIC CONTENT
       Supports feeds, comments, search results, and lists
    ----------------------------------------------------- */

    function start() {

        scan(document);

        const observer = new MutationObserver((mutations) => {

            for (const mutation of mutations) {

                if (mutation.type === "attributes") {
                    registerElement(mutation.target);
                    continue;
                }

                for (const node of mutation.addedNodes) {

                    if (node.nodeType === Node.ELEMENT_NODE) {
                        scan(node);
                    }
                }
            }
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["data-iqranix-user-uid"]
        });
    }


    return {
        start,
        scan,
        registerElement
    };

})();


/* ---------------------------------------------------------
   START AFTER THE DOCUMENT IS READY
--------------------------------------------------------- */

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        IQRANIX_VERIFICATION.start,
        { once: true }
    );

} else {

    IQRANIX_VERIFICATION.start();

}


/* Optional access for page-specific dynamic renderers. */
window.IQRANIX_VERIFICATION = IQRANIX_VERIFICATION;
