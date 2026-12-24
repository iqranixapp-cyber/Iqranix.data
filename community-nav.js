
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

    const isCurrentPage = currentPage === item.page ||
        (currentPage === "new-conversation.html" && item.page === "messages.html");

    if (isCurrentPage) {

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

/*
   IMPORTANT: Keep the navigation outside <body>.
   The swipe engine applies will-change/transform to body, which can
   turn fixed descendants into body-relative elements on Android.
   Mounting directly under <html> keeps the bar viewport-fixed.
*/
if (mount && mount.parentElement !== document.documentElement) {
    document.documentElement.appendChild(mount);
}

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
   IQRANIX — FINGER-TRACKED FAST COMMUNITY SWIPING

   - The current page follows the finger 1:1 after horizontal intent.
   - A quick flick commits with a short 145–190ms exit.
   - A slow/short drag springs back smoothly.
   - Vertical scrolling stays native; controls and horizontal feeds
     are excluded so Stories/Reels interactions are not hijacked.
   - Adjacent documents are prefetched to reduce navigation wait.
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
    const previousPage = index > 0 ? COMMUNITY_SWIPE_ORDER[index - 1] : MAIN_APP_PAGE;
    const nextPage = index < COMMUNITY_SWIPE_ORDER.length - 1
        ? COMMUNITY_SWIPE_ORDER[index + 1] : null;

    [previousPage, nextPage].filter(Boolean).forEach(page => {
        if (document.querySelector(`link[rel="prefetch"][href="${page}"]`)) return;
        const hint = document.createElement("link");
        hint.rel = "prefetch";
        hint.href = page;
        hint.as = "document";
        document.head.appendChild(hint);
    });

    const IGNORE = [
        "a", "button", "input", "textarea", "select", "option", "label",
        "audio", "canvas", "iframe", "[contenteditable='true']",
        "[role='button']", "[data-no-community-swipe]", ".mobile-bottom-nav",
        ".story-list", ".stories-row", ".stories-container", ".story-carousel",
        ".horizontal-scroll", ".swiper", ".carousel"
    ].join(",");

    const root = document.documentElement;
    const page = document.body;
    if (!page) return;

    // Preserve native vertical panning while reserving horizontal gestures here.
    root.style.touchAction = "pan-y";
    page.style.willChange = "transform";
    page.style.backfaceVisibility = "hidden";
    page.style.transformOrigin = "center center";

    const MIN_COMMIT_DISTANCE = 34;
    const FLICK_VELOCITY = 0.34; // px/ms
    const MAX_GESTURE_MS = 900;
    const EDGE_RESISTANCE = 0.22;
    const EXIT_MS = 155;
    const SPRING_MS = 185;

    let tracking = false;
    let horizontalIntent = false;
    let locked = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastTime = 0;
    let startTime = 0;
    let velocityX = 0;
    let activePointerId = null;

    function ignored(target) {
        if (!(target instanceof Element) || target.closest(IGNORE)) return true;
        for (let node = target; node && node !== document.body; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 12) return true;
        }
        return false;
    }

    function destinationFor(dx) {
        return dx < 0 ? nextPage : previousPage;
    }

    function paint(dx) {
        page.style.transition = "none";
        page.style.transform = `translate3d(${dx}px,0,0)`;
    }

    function springBack() {
        page.style.transition = `transform ${SPRING_MS}ms cubic-bezier(.18,.82,.22,1)`;
        page.style.transform = "translate3d(0,0,0)";
        window.setTimeout(() => {
            if (!locked) page.style.transition = "";
        }, SPRING_MS + 25);
    }

    function commit(dx, destination) {
        if (!destination) {
            springBack();
            return;
        }
        locked = true;
        markCommunityEntered();
        const sign = dx < 0 ? -1 : 1;
        const travel = Math.max(window.innerWidth * 1.04, Math.abs(dx) + 80);
        const duration = Math.max(135, Math.min(EXIT_MS + 35, EXIT_MS - Math.abs(velocityX) * 18));
        page.style.transition = `transform ${duration}ms cubic-bezier(.22,.78,.18,1)`;
        page.style.transform = `translate3d(${sign * travel}px,0,0)`;
        window.setTimeout(() => window.location.assign(destination), duration + 12);
    }

    function begin(x, y, target, pointerId = null) {
        if (locked || ignored(target)) return;
        tracking = true;
        horizontalIntent = false;
        activePointerId = pointerId;
        startX = lastX = x;
        startY = y;
        startTime = lastTime = performance.now();
        velocityX = 0;
    }

    function move(x, y, event) {
        if (!tracking || locked) return;
        const dx = x - startX;
        const dy = y - startY;
        if (!horizontalIntent) {
            if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx) * 1.08) {
                tracking = false;
                return;
            }
            if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy) * 1.18) return;
            horizontalIntent = true;
        }
        if (event && event.cancelable) event.preventDefault();
        const now = performance.now();
        const dt = Math.max(1, now - lastTime);
        velocityX = (x - lastX) / dt;
        lastX = x;
        lastTime = now;

        const hasDestination = Boolean(destinationFor(dx));
        const resisted = hasDestination ? dx : dx * EDGE_RESISTANCE;
        paint(resisted);
    }

    function finish(x, y) {
        if (!tracking || locked) { tracking = false; return; }
        tracking = false;
        if (!horizontalIntent) return;
        const dx = x - startX;
        const dy = y - startY;
        const elapsed = performance.now() - startTime;
        if (elapsed > MAX_GESTURE_MS || Math.abs(dy) > Math.abs(dx) * 0.9) {
            springBack();
            return;
        }
        const flick = Math.abs(velocityX) >= FLICK_VELOCITY && Math.abs(dx) >= 22;
        const enoughTravel = Math.abs(dx) >= Math.max(MIN_COMMIT_DISTANCE, window.innerWidth * 0.12);
        if (flick || enoughTravel) commit(dx, destinationFor(dx));
        else springBack();
    }

    // Pointer events cover modern Android browsers/WebViews and mouse testing.
    if (window.PointerEvent) {
        document.addEventListener("pointerdown", event => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            begin(event.clientX, event.clientY, event.target, event.pointerId);
        }, { passive: true });
        document.addEventListener("pointermove", event => {
            if (!tracking || (activePointerId !== null && event.pointerId !== activePointerId)) return;
            move(event.clientX, event.clientY, event);
        }, { passive: false });
        document.addEventListener("pointerup", event => {
            if (activePointerId !== null && event.pointerId !== activePointerId) return;
            finish(event.clientX, event.clientY);
            activePointerId = null;
        }, { passive: true });
        document.addEventListener("pointercancel", () => {
            tracking = false;
            activePointerId = null;
            if (!locked && horizontalIntent) springBack();
        }, { passive: true });
    } else {
        document.addEventListener("touchstart", event => {
            if (event.touches.length !== 1) { tracking = false; return; }
            const t = event.touches[0];
            begin(t.clientX, t.clientY, event.target);
        }, { passive: true });
        document.addEventListener("touchmove", event => {
            if (!tracking || event.touches.length !== 1) return;
            const t = event.touches[0];
            move(t.clientX, t.clientY, event);
        }, { passive: false });
        document.addEventListener("touchend", event => {
            const t = event.changedTouches[0];
            if (t) finish(t.clientX, t.clientY);
        }, { passive: true });
        document.addEventListener("touchcancel", () => {
            tracking = false;
            if (!locked && horizontalIntent) springBack();
        }, { passive: true });
    }

    window.addEventListener("pageshow", () => {
        locked = false;
        tracking = false;
        horizontalIntent = false;
        page.style.transition = "";
        page.style.transform = "";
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
