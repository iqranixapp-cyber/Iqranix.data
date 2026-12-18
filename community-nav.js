
/* =====================================================
   IQRANIX — SIGNATURE COMMUNITY NAVIGATION
   Firebase JS SDK 12.17.1

   Features:
   - Original IQRANIX SVG navigation icons
   - Royal Sapphire and Champagne Gold identity
   - Compact five-item bottom navigation
   - Signed-in member avatar
   - Global IQRANIX verification system
   - Prevents reloading the current page
   - Remembers Community entry for this tab session
   - Android/browser Back returns to index.html
   - Community page swipe navigation
===================================================== */

"use strict";

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


/* =====================================================
   GLOBAL VERIFICATION SYSTEM
===================================================== */

// Starts the shared live verification system.
// It detects identity elements carrying data-iqranix-user-uid.
import "./verification.js";


/* =====================================================
   GLOBAL VERIFICATION STYLES
===================================================== */

(function loadIqranixVerificationStyles() {

    const stylesheetId = "iqranix-global-verification-css";

    if (document.getElementById(stylesheetId)) {
        return;
    }

    const stylesheet = document.createElement("link");

    stylesheet.id = stylesheetId;
    stylesheet.rel = "stylesheet";
    stylesheet.href = "./verification.css";

    document.head.appendChild(stylesheet);

})();


/* =====================================================
   CONFIGURATION
===================================================== */

const COMMUNITY_ENTRY_KEY = "iqranix_community_entered";

const MAIN_APP_PAGE = "index.html";

const COMMUNITY_PAGES = [
    "community.html",
    "account.html",
    "search.html",
    "reels.html",
    "messages.html",
    "saved.html"
];


/* =====================================================
   CURRENT PAGE
===================================================== */

const currentPage = window.location.pathname
    .split("/")
    .pop()
    .toLowerCase();


/* =====================================================
   ORIGINAL IQRANIX ICON COLLECTION
===================================================== */

const ICONS = {

    home: `
        <svg class="iq-nav-icon" viewBox="0 0 24 24"
             aria-hidden="true">
            <path d="M3.5 10.5 12 3.8l8.5 6.7"/>
            <path d="M5.5 9.5v10.2h13V9.5"/>
            <path d="M9.2 19.7v-6.1h5.6v6.1"/>
        </svg>
    `,

    search: `
        <svg class="iq-nav-icon" viewBox="0 0 24 24"
             aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5"/>
            <path d="m15.3 15.3 5 5"/>
            <path d="m10.5 7.5.8 2.1 2.2.8-2.2.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z"/>
        </svg>
    `,

    reels: `
        <svg class="iq-nav-icon" viewBox="0 0 24 24"
             aria-hidden="true">
            <rect x="3.5" y="4" width="17" height="16"
                  rx="3"/>
            <path d="m10 8.2 5.5 3.8-5.5 3.8z"/>
            <path d="m7 4 3 4"/>
            <path d="m14 4 3 4"/>
        </svg>
    `,

    messages: `
        <svg class="iq-nav-icon" viewBox="0 0 24 24"
             aria-hidden="true">
            <path d="M20 11.5a8 8 0 0 1-8 8
                     8.7 8.7 0 0 1-3.4-.7L4 20l1.2-4.1
                     A8 8 0 1 1 20 11.5Z"/>
            <path d="M8 11.5h.01"/>
            <path d="M12 11.5h.01"/>
            <path d="M16 11.5h.01"/>
        </svg>
    `,

    account: `
        <svg class="iq-nav-icon" viewBox="0 0 24 24"
             aria-hidden="true">
            <path d="M12 3.5a8.5 8.5 0 1 0 0 17
                     8.5 8.5 0 0 0 0-17Z"/>
            <circle cx="12" cy="9.5" r="2.5"/>
            <path d="M7.5 17a5.2 5.2 0 0 1 9 0"/>
        </svg>
    `

};


/* =====================================================
   REMEMBER COMMUNITY ENTRY
===================================================== */

function markCommunityEntered() {

    try {

        sessionStorage.setItem(
            COMMUNITY_ENTRY_KEY,
            "true"
        );

    } catch (error) {

        console.warn(
            "Could not save Community session:",
            error
        );

    }

}


/* =====================================================
   ANDROID / BROWSER BACK BUTTON
===================================================== */

function setupCommunityBackButton() {

    if (!COMMUNITY_PAGES.includes(currentPage)) {
        return;
    }

    history.pushState(
        { iqranixCommunity: true },
        "",
        window.location.href
    );

    window.addEventListener("popstate", () => {

        window.location.replace(MAIN_APP_PAGE);

    });

}


/* =====================================================
   CREATE NAVIGATION ITEM
===================================================== */

function createNavigationLink(item) {

    const link = document.createElement("a");

    link.href = item.page;

    link.className = "iq-nav-link";

    link.dataset.communityPage = item.page;

    link.setAttribute("aria-label", item.label);

    link.title = item.label;

    if (currentPage === item.page) {

        link.classList.add("active");

        link.setAttribute(
            "aria-current",
            "page"
        );

    }

    link.innerHTML = `
        ${item.icon}
        <span class="iq-nav-label">${item.label}</span>
    `;

    return link;

}


/* =====================================================
   CREATE ACCOUNT NAVIGATION ITEM
===================================================== */

function createAccountLink() {

    const link = document.createElement("a");

    link.href = "account.html";

    link.className = "iq-nav-link";

    link.dataset.communityPage = "account.html";

    link.setAttribute(
        "aria-label",
        "Account"
    );

    link.title = "Account";

    if (currentPage === "account.html") {

        link.classList.add("active");

        link.setAttribute(
            "aria-current",
            "page"
        );

    }

    const avatarContainer = document.createElement("span");

    avatarContainer.className = "iq-nav-avatar";

    const avatar = document.createElement("img");

    avatar.id = "bottomNavAvatar";

    avatar.alt = "";

    avatar.hidden = true;

    const fallback = document.createElement("span");

    fallback.id = "bottomNavAvatarFallback";

    fallback.innerHTML = ICONS.account;

    avatarContainer.append(
        avatar,
        fallback
    );

    const label = document.createElement("span");

    label.className = "iq-nav-label";

    label.textContent = "Account";

    link.append(
        avatarContainer,
        label
    );

    return link;

}


/* =====================================================
   NAVIGATION DESTINATIONS

   Account is created separately because it contains
   the signed-in member's profile image.
===================================================== */

const navigationItems = [

    {
        page: "community.html",
        label: "Home",
        icon: ICONS.home
    },

    {
        page: "search.html",
        label: "Search",
        icon: ICONS.search
    },

    {
        page: "reels.html",
        label: "Lamhaat",
        icon: ICONS.reels
    },

    {
        page: "messages.html",
        label: "Chats",
        icon: ICONS.messages
    }

];


/* =====================================================
   BUILD AND MOUNT NAVIGATION
===================================================== */

const mount = document.getElementById(
    "communityNavMount"
);

if (mount) {

    markCommunityEntered();

    setupCommunityBackButton();

    const navigation = document.createElement("nav");

    navigation.className = "mobile-bottom-nav";

    navigation.setAttribute(
        "aria-label",
        "IQRANIX Community navigation"
    );

    navigationItems.forEach(item => {

        navigation.appendChild(
            createNavigationLink(item)
        );

    });

    navigation.appendChild(
        createAccountLink()
    );

    mount.replaceChildren(navigation);


    /* NAVIGATION CLICK HANDLING */

    navigation.querySelectorAll(
        "[data-community-page]"
    ).forEach(link => {

        link.addEventListener("click", event => {

            const targetPage =
                link.dataset.communityPage;

            markCommunityEntered();

            if (targetPage === currentPage) {

                event.preventDefault();

            }

        });

    });

}


/* =====================================================
   AVATAR FALLBACK
===================================================== */

function showAvatarFallback(avatar, fallback) {

    avatar.hidden = true;

    fallback.hidden = false;

}


/* =====================================================
   LOAD MEMBER AVATAR
===================================================== */

async function loadMemberAvatar(user) {

    const avatar = document.getElementById(
        "bottomNavAvatar"
    );

    const fallback = document.getElementById(
        "bottomNavAvatarFallback"
    );

    if (!avatar || !fallback) {
        return;
    }

    if (!user) {

        showAvatarFallback(
            avatar,
            fallback
        );

        return;

    }

    avatar.hidden = true;

    fallback.hidden = false;

    let photoURL = user.photoURL || "";

    try {

        const userSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (userSnapshot.exists()) {

            const userData = userSnapshot.data();

            photoURL =
                userData.avatar ||
                userData.photoURL ||
                photoURL;

        }

    } catch (error) {

        console.warn(
            "Could not load IQRANIX navigation profile:",
            error
        );

    }

    if (!photoURL) {

        showAvatarFallback(
            avatar,
            fallback
        );

        return;

    }

    avatar.onload = () => {

        avatar.hidden = false;

        fallback.hidden = true;

    };

    avatar.onerror = () => {

        showAvatarFallback(
            avatar,
            fallback
        );

    };

    avatar.src = photoURL;

}


/* =====================================================
   HIGH-RESPONSIVENESS COMMUNITY PAGE SWIPING

   Swipe left  = next Community page
   Swipe right = previous Community page

   The gesture is deliberately ignored when it begins
   on controls, links, editable fields, videos, or a
   horizontally scrollable component. Vertical scrolling
   remains native and is never intercepted.
===================================================== */

const COMMUNITY_SWIPE_ORDER = [
    "community.html",
    "search.html",
    "reels.html",
    "messages.html",
    "account.html"
];

function setupCommunityPageSwiping() {

    if (!COMMUNITY_SWIPE_ORDER.includes(currentPage)) {
        return;
    }

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let trackingTouch = false;

    const MIN_SWIPE_DISTANCE = 78;
    const MAX_VERTICAL_DRIFT = 65;
    const MAX_SWIPE_TIME = 700;

    const ignoredSelector = [
        "a",
        "button",
        "input",
        "textarea",
        "select",
        "label",
        "video",
        "audio",
        "[contenteditable='true']",
        "[data-no-community-swipe]",
        ".mobile-bottom-nav",
        ".saved-filters",
        ".story-list",
        ".stories-row"
    ].join(",");

    function beganOnIgnoredElement(target) {

        if (!(target instanceof Element)) {
            return true;
        }

        if (target.closest(ignoredSelector)) {
            return true;
        }

        let element = target;

        while (element && element !== document.body) {

            const style = window.getComputedStyle(element);
            const overflowX = style.overflowX;

            const canScrollHorizontally =
                (overflowX === "auto" || overflowX === "scroll") &&
                element.scrollWidth > element.clientWidth + 8;

            if (canScrollHorizontally) {
                return true;
            }

            element = element.parentElement;

        }

        return false;

    }

    document.addEventListener("touchstart", event => {

        if (event.touches.length !== 1) {
            trackingTouch = false;
            return;
        }

        const touch = event.touches[0];

        if (beganOnIgnoredElement(event.target)) {
            trackingTouch = false;
            return;
        }

        startX = touch.clientX;
        startY = touch.clientY;
        startTime = Date.now();
        trackingTouch = true;

    }, { passive: true });

    document.addEventListener("touchmove", event => {

        if (!trackingTouch || event.touches.length !== 1) {
            trackingTouch = false;
            return;
        }

        const touch = event.touches[0];
        const deltaX = touch.clientX - startX;
        const deltaY = touch.clientY - startY;

        // If the movement is clearly vertical, stop tracking it.
        if (Math.abs(deltaY) > Math.abs(deltaX) * 1.15) {
            trackingTouch = false;
        }

    }, { passive: true });

    document.addEventListener("touchend", event => {

        if (!trackingTouch || !event.changedTouches.length) {
            trackingTouch = false;
            return;
        }

        trackingTouch = false;

        const touch = event.changedTouches[0];
        const deltaX = touch.clientX - startX;
        const deltaY = touch.clientY - startY;
        const elapsed = Date.now() - startTime;

        if (elapsed > MAX_SWIPE_TIME) return;
        if (Math.abs(deltaX) < MIN_SWIPE_DISTANCE) return;
        if (Math.abs(deltaY) > MAX_VERTICAL_DRIFT) return;
        if (Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;

        const currentIndex = COMMUNITY_SWIPE_ORDER.indexOf(currentPage);

        if (currentIndex < 0) return;

        const direction = deltaX < 0 ? 1 : -1;
        const nextIndex = currentIndex + direction;

        if (
            nextIndex < 0 ||
            nextIndex >= COMMUNITY_SWIPE_ORDER.length
        ) {
            return;
        }

        markCommunityEntered();

        window.location.href =
            COMMUNITY_SWIPE_ORDER[nextIndex];

    }, { passive: true });

    document.addEventListener("touchcancel", () => {

        trackingTouch = false;

    }, { passive: true });

}

setupCommunityPageSwiping();


/* =====================================================
   AUTHENTICATION STATE
===================================================== */

onAuthStateChanged(auth, user => {

    loadMemberAvatar(user);

});


/* =====================================================
   END — IQRANIX SIGNATURE COMMUNITY NAVIGATION
===================================================== */
