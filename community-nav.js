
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
        label: "Reels",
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
   INSTAGRAM-STYLE COMMUNITY PAGE SWIPING

   Left swipe  -> next Community destination
   Right swipe -> previous destination
   Right swipe on Community Home -> official IQRANIX Home

   Uses a short distance / velocity threshold. It never
   prevents native vertical scrolling and ignores controls
   and horizontal carousels such as Stories.
===================================================== */

const COMMUNITY_SWIPE_ORDER = [
    "community.html",
    "search.html",
    "reels.html",
    "messages.html",
    "account.html"
];

function setupCommunityPageSwiping() {
    if (!COMMUNITY_SWIPE_ORDER.includes(currentPage)) return;

    const index = COMMUNITY_SWIPE_ORDER.indexOf(currentPage);
    const previousPage = index > 0
        ? COMMUNITY_SWIPE_ORDER[index - 1]
        : MAIN_APP_PAGE;
    const nextPage = index < COMMUNITY_SWIPE_ORDER.length - 1
        ? COMMUNITY_SWIPE_ORDER[index + 1]
        : null;

    // Warm the adjacent document cache where the browser permits it.
    [previousPage, nextPage].filter(Boolean).forEach(page => {
        if (document.querySelector(`link[rel="prefetch"][href="${page}"]`)) return;
        const hint = document.createElement("link");
        hint.rel = "prefetch";
        hint.href = page;
        hint.as = "document";
        document.head.appendChild(hint);
    });

    const IGNORE = [
        "a", "button", "input", "textarea", "select", "option",
        "label", "video", "audio", "canvas", "iframe",
        "[contenteditable='true']", "[role='button']",
        "[data-no-community-swipe]",
        ".mobile-bottom-nav", ".story-list", ".stories-row",
        ".stories-container", ".story-carousel", ".reels-feed",
        ".horizontal-scroll", ".swiper", ".carousel"
    ].join(",");

    const MIN_DISTANCE = 46;
    const FAST_DISTANCE = 30;
    const FAST_VELOCITY = 0.48; // px per millisecond
    const MAX_DURATION = 650;
    const MAX_VERTICAL_RATIO = 0.85;

    let startX = 0;
    let startY = 0;
    let startAt = 0;
    let tracking = false;
    let locked = false;

    function isIgnoredStart(target) {
        if (!(target instanceof Element)) return true;
        if (target.closest(IGNORE)) return true;

        // Do not take over a horizontally scrollable component.
        for (let node = target; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            const horizontal = /(auto|scroll)/.test(style.overflowX);
            if (horizontal && node.scrollWidth > node.clientWidth + 12) return true;
        }
        return false;
    }

    function begin(x, y, target, touches) {
        if (locked || touches !== 1 || isIgnoredStart(target)) {
            tracking = false;
            return;
        }
        startX = x;
        startY = y;
        startAt = performance.now();
        tracking = true;
    }

    document.addEventListener("touchstart", event => {
        if (event.touches.length !== 1) {
            tracking = false;
            return;
        }
        const touch = event.touches[0];
        begin(touch.clientX, touch.clientY, event.target, event.touches.length);
    }, { passive: true });

    document.addEventListener("touchmove", event => {
        if (!tracking || event.touches.length !== 1) {
            tracking = false;
            return;
        }
        const touch = event.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;

        // Release the gesture immediately when it is a vertical scroll.
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.05) {
            tracking = false;
        }
    }, { passive: true });

    document.addEventListener("touchend", event => {
        if (!tracking || !event.changedTouches.length || locked) {
            tracking = false;
            return;
        }
        tracking = false;

        const touch = event.changedTouches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const elapsed = performance.now() - startAt;
        const distance = Math.abs(dx);
        const velocity = distance / Math.max(elapsed, 1);

        if (elapsed > MAX_DURATION) return;
        if (Math.abs(dy) > 54) return;
        if (Math.abs(dy) > distance * MAX_VERTICAL_RATIO) return;

        const intentionalFastSwipe =
            distance >= FAST_DISTANCE && velocity >= FAST_VELOCITY;
        if (distance < MIN_DISTANCE && !intentionalFastSwipe) return;

        const destination = dx < 0 ? nextPage : previousPage;
        if (!destination) return;

        locked = true;
        markCommunityEntered();

        // Native page navigation preserves each page's own app lifecycle.
        window.location.assign(destination);
    }, { passive: true });

    document.addEventListener("touchcancel", () => {
        tracking = false;
    }, { passive: true });

    window.addEventListener("pageshow", () => {
        locked = false;
        tracking = false;
    });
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
