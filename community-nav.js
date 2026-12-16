
/* =====================================================
   IQRANIX — SIGNATURE COMMUNITY NAVIGATION
   Firebase JS SDK 12.17.1

   Features:
   - Original IQRANIX SVG navigation icons
   - Royal Sapphire and Champagne Gold identity
   - Compact five-item bottom navigation
   - Signed-in member avatar
   - Prevents reloading the current page
   - Remembers Community entry for this tab session
   - Android/browser Back returns to index.html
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
   CONFIGURATION
===================================================== */

const COMMUNITY_ENTRY_KEY = "iqranix_community_entered";

const MAIN_APP_PAGE = "index.html";

const COMMUNITY_PAGES = [
    "community.html",
    "account.html",
    "search.html",
    "reels.html",
    "messages.html"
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
        label: "Messages",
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
   AUTHENTICATION STATE
===================================================== */

onAuthStateChanged(auth, user => {

    loadMemberAvatar(user);

});

/* ============================================================
   IQRANIX COMMUNITY — HORIZONTAL SWIPE NAVIGATION
   Swipe left  = Next Community page
   Swipe right = Previous Community page

   Order:
   community.html → search.html → reels.html
   → messages.html → account.html

   Existing bottom navigation remains unchanged.
============================================================ */

(function setupCommunitySwipeNavigation() {
    "use strict";

    const SWIPE_PAGES = [
        "community.html",
        "search.html",
        "reels.html",
        "messages.html",
        "account.html"
    ];

    const SWIPE_DISTANCE = 70;
    const DIRECTION_RATIO = 1.35;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let tracking = false;

    const currentFile =
        window.location.pathname.split("/").pop().toLowerCase();

    const currentIndex = SWIPE_PAGES.indexOf(currentFile);

    // Do not activate on pages outside the main Community navigation.
    if (currentIndex === -1) return;

    function isExcludedTarget(target) {
        if (!(target instanceof Element)) return true;

        // Never interfere with interactive controls.
        if (
            target.closest(
                'input, textarea, select, button, a, ' +
                '[contenteditable="true"], [data-no-swipe], ' +
                '[role="dialog"], video, audio'
            )
        ) {
            return true;
        }

        // Preserve horizontal scrolling areas such as galleries.
        let element = target;

        while (element && element !== document.body) {
            const style = window.getComputedStyle(element);

            const canScrollHorizontally =
                element.scrollWidth > element.clientWidth + 5 &&
                (
                    style.overflowX === "auto" ||
                    style.overflowX === "scroll"
                );

            if (canScrollHorizontally) return true;

            element = element.parentElement;
        }

        return false;
    }

    document.addEventListener("touchstart", function (event) {
        if (event.touches.length !== 1) {
            tracking = false;
            return;
        }

        const touch = event.touches[0];

        if (isExcludedTarget(event.target)) {
            tracking = false;
            return;
        }

        startX = touch.clientX;
        startY = touch.clientY;
        startTime = Date.now();
        tracking = true;

    }, { passive: true });

    document.addEventListener("touchmove", function (event) {
        if (!tracking || event.touches.length !== 1) {
            tracking = false;
        }
    }, { passive: true });

    document.addEventListener("touchend", function (event) {
        if (!tracking || !event.changedTouches.length) {
            tracking = false;
            return;
        }

        tracking = false;

        const touch = event.changedTouches[0];

        const deltaX = touch.clientX - startX;
        const deltaY = touch.clientY - startY;

        const elapsed = Date.now() - startTime;

        // Ignore vertical scrolling and small movements.
        if (
            Math.abs(deltaX) < SWIPE_DISTANCE ||
            Math.abs(deltaX) < Math.abs(deltaY) * DIRECTION_RATIO
        ) {
            return;
        }

        // Ignore unusually long gestures.
        if (elapsed > 1000) return;

        let nextIndex = currentIndex;

        if (deltaX < 0) {
            // Swipe left: move forward.
            nextIndex++;
        } else {
            // Swipe right: move backward.
            nextIndex--;
        }

        // Do not wrap around at either end.
        if (
            nextIndex < 0 ||
            nextIndex >= SWIPE_PAGES.length
        ) {
            return;
        }

        const destination = SWIPE_PAGES[nextIndex];

        if (destination) {
            window.location.href = destination;
        }

    }, { passive: true });

    document.addEventListener("touchcancel", function () {
        tracking = false;
    }, { passive: true });

})();


/* =====================================================
   END — IQRANIX SIGNATURE COMMUNITY NAVIGATION
===================================================== */
