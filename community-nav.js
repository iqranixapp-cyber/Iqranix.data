
/* =====================================================
   IQRANIX — SHARED COMMUNITY NAVIGATION
   Firebase JS SDK 12.17.1

   Features:
   - Shared bottom navigation
   - Account avatar
   - Prevents reloading the current page
   - Remembers Community entry for this tab session
   - Android Back returns to index.html
===================================================== */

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
   ANDROID BACK BUTTON HANDLING
===================================================== */

function setupCommunityBackButton() {

    if (!COMMUNITY_PAGES.includes(currentPage)) {
        return;
    }

    // Create a history entry so Android/browser Back
    // can be handled while the user is in Community.

    history.pushState(
        { iqranixCommunity: true },
        "",
        window.location.href
    );

    window.addEventListener("popstate", () => {

        // First Back press from Community:
        // return to the main IQRANIX application.

        window.location.replace(MAIN_APP_PAGE);

    });

}


/* =====================================================
   NAVIGATION
===================================================== */

const mount = document.getElementById("communityNavMount");

if (mount) {

    markCommunityEntered();

    setupCommunityBackButton();

    const navigationItems = [

        {
            page: "community.html",
            label: "Home",
            icon: "fa-solid fa-house"
        },

        {
            page: "search.html",
            label: "Search",
            icon: "fa-solid fa-magnifying-glass"
        },

        {
            page: "reels.html",
            label: "Reels",
            icon: "fa-solid fa-clapperboard"
        },

        {
            page: "messages.html",
            label: "Messages",
            icon: "fa-regular fa-paper-plane"
        }

    ];


    /* =================================================
       CREATE NAVIGATION
    ================================================= */

    const navigation = document.createElement("nav");

    navigation.className = "mobile-bottom-nav";

    navigation.setAttribute(
        "aria-label",
        "Community navigation"
    );


    navigation.innerHTML = navigationItems.map(item => {

        const active = currentPage === item.page;

        return `

            <a
                href="${item.page}"
                class="${active ? "active" : ""}"
                aria-label="${item.label}"
                ${active ? 'aria-current="page"' : ""}
                data-community-page="${item.page}"
            >

                <i
                    class="${item.icon}"
                    aria-hidden="true"
                ></i>

            </a>

        `;

    }).join("") + `

        <a
            href="account.html"
            class="${currentPage === "account.html" ? "active" : ""}"
            aria-label="Account"
            ${currentPage === "account.html" ? 'aria-current="page"' : ""}
            data-community-page="account.html"
        >

            <span class="nav-profile">

                <img
                    id="bottomNavAvatar"
                    src=""
                    alt=""
                    hidden
                >

                <i
                    id="bottomNavAvatarFallback"
                    class="fa-regular fa-user"
                    aria-hidden="true"
                ></i>

            </span>

        </a>

    `;


    mount.replaceChildren(navigation);


    /* =================================================
       HANDLE COMMUNITY NAVIGATION
    ================================================= */

    navigation.querySelectorAll("[data-community-page]")
        .forEach(link => {

            link.addEventListener("click", event => {

                const targetPage =
                    link.dataset.communityPage;

                // Remember Community before navigation.

                markCommunityEntered();

                // If already on this page, prevent reload.

                if (targetPage === currentPage) {

                    event.preventDefault();

                    return;

                }

                // Other Community pages can load normally.
                // The session flag prevents the loader
                // from appearing again on Community Home.

            });

        });


    /* =================================================
       LOAD ACCOUNT PHOTO
    ================================================= */

    onAuthStateChanged(auth, async user => {

        const avatar = document.getElementById(
            "bottomNavAvatar"
        );

        const fallback = document.getElementById(
            "bottomNavAvatarFallback"
        );

        if (!avatar || !fallback) return;


        if (!user) {

            avatar.hidden = true;

            fallback.hidden = false;

            return;

        }


        let photoURL = user.photoURL || "";


        try {

            const userRef = doc(
                db,
                "users",
                user.uid
            );

            const userSnap = await getDoc(userRef);


            if (userSnap.exists()) {

                const userData = userSnap.data();

                photoURL =
                    userData.avatar ||
                    userData.photoURL ||
                    photoURL;

            }

        } catch (error) {

            console.warn(
                "Could not load navigation profile photo:",
                error
            );

        }


        if (photoURL) {

            avatar.onload = () => {

                avatar.hidden = false;

                fallback.hidden = true;

            };


            avatar.onerror = () => {

                avatar.hidden = true;

                fallback.hidden = false;

            };


            avatar.src = photoURL;

        } else {

            avatar.hidden = true;

            fallback.hidden = false;

        }

    });

}
