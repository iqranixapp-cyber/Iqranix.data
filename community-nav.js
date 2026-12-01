/* =====================================================
   IQRANIX — SHARED COMMUNITY NAVIGATION
   Firebase JS SDK 12.17.1
===================================================== */

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


const mount = document.getElementById("communityNavMount");

if (mount) {

    const currentPage = window.location.pathname
        .split("/")
        .pop()
        .toLowerCase();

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

    const navigation = document.createElement("nav");

    navigation.className = "mobile-bottom-nav";
    navigation.setAttribute("aria-label", "Community navigation");

    navigation.innerHTML = navigationItems.map(item => {

        const active = currentPage === item.page;

        return `
            <a
                href="${item.page}"
                class="${active ? "active" : ""}"
                aria-label="${item.label}"
                ${active ? 'aria-current="page"' : ""}
            >
                <i class="${item.icon}" aria-hidden="true"></i>
            </a>
        `;

    }).join("") + `
        <a
            href="account.html"
            class="${currentPage === "account.html" ? "active" : ""}"
            aria-label="Account"
            ${currentPage === "account.html" ? 'aria-current="page"' : ""}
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

    mount.appendChild(navigation);


    /* LOAD ACCOUNT PHOTO */

    onAuthStateChanged(auth, async (user) => {

        const avatar = document.getElementById("bottomNavAvatar");
        const fallback = document.getElementById("bottomNavAvatarFallback");

        if (!avatar || !fallback) return;

        if (!user) {
            avatar.hidden = true;
            fallback.hidden = false;
            return;
        }

        let photoURL = user.photoURL || "";

        try {

            const userRef = doc(db, "users", user.uid);
            const userSnap = await getDoc(userRef);

            if (userSnap.exists()) {

                const userData = userSnap.data();

                photoURL =
                    userData.avatar ||
                    userData.photoURL ||
                    photoURL;
            }

        } catch (error) {
            console.warn("Could not load navigation profile photo:", error);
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
