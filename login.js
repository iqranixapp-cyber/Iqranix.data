
/* ============================================================
   IQRANIX — LOGIN / AUTHENTICATION
   GitHub Pages compatible
   Google Popup + Email/Password
   Firebase JS SDK 12.17.1
   ============================================================ */

import { auth, db } from "./firebase-config.js";

import {
    GoogleAuthProvider,
    signInWithPopup,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* ============================================================
   ELEMENTS
   ============================================================ */

const googleButton = document.getElementById("google-login");
const loginForm = document.getElementById("login-form");
const signupButton = document.getElementById("signup-btn");
const forgotButton = document.getElementById("forgot-password");
const loginButton = document.getElementById("login-btn");
const message = document.getElementById("message");

/* ============================================================
   STATE
   ============================================================ */

let routingUid = null;
let routingPromise = null;
let pageLeaving = false;

/* ============================================================
   MESSAGE HANDLER
   ============================================================ */

function showMessage(text, type = "error") {
    if (!message) {
        console.log(text);
        return;
    }

    message.textContent = text;
    message.className = "message";

    message.classList.add(
        type === "success" ? "success" : "error"
    );
}

/* ============================================================
   LOADING HANDLER
   ============================================================ */

function setLoading(loading) {
    [
        googleButton,
        loginButton,
        signupButton,
        forgotButton
    ].forEach(button => {
        if (button) button.disabled = loading;
    });
}

/* ============================================================
   ERROR HANDLER
   ============================================================ */

function getFriendlyError(error) {
    console.error("IQRANIX Authentication Error:", error);

    switch (error?.code) {
        case "auth/invalid-email":
            return "Please enter a valid email address.";

        case "auth/user-not-found":
        case "auth/wrong-password":
        case "auth/invalid-credential":
            return "The email or password is incorrect.";

        case "auth/email-already-in-use":
            return "An account already exists with this email.";

        case "auth/weak-password":
            return "Please choose a stronger password.";

        case "auth/unauthorized-domain":
            return "Your GitHub Pages domain is not authorized in Firebase.";

        case "auth/operation-not-allowed":
            return "This sign-in method is not enabled.";

        case "auth/network-request-failed":
            return "Network connection failed. Please try again.";

        case "auth/too-many-requests":
            return "Too many attempts. Please wait before trying again.";

        case "auth/popup-blocked":
            return "Your browser blocked the Google sign-in window.";

        case "auth/popup-closed-by-user":
            return "Google sign-in was cancelled.";

        case "auth/cancelled-popup-request":
            return "Another Google sign-in request is already running.";

        case "auth/web-storage-unsupported":
            return "Your browser does not support the required authentication storage.";

        case "permission-denied":
        case "firestore/permission-denied":
            return "Firestore denied access to your profile. Check your security rules.";

        default:
            return error?.message || "Something went wrong. Please try again.";
    }
}

async function ensurePublicProfile(user, profile) {
    const publicData = {
        uid: user.uid,
        name: profile.name || profile.displayName || user.displayName || "IQRANIX Member",
        displayName: profile.displayName || profile.name || user.displayName || "IQRANIX Member",
        avatar: profile.avatar || profile.photoURL || user.photoURL || "",
        photoURL: profile.photoURL || profile.avatar || user.photoURL || "",
        bio: profile.bio || "",
        updatedAt: serverTimestamp()
    };

    if (typeof profile.isPrivate === "boolean") {
        publicData.isPrivate = profile.isPrivate;
    }

    const usernameLower = profile.usernameLower;
    if (
        typeof usernameLower === "string" &&
        /^[a-z0-9_]{3,20}$/.test(usernameLower) &&
        profile.username === usernameLower
    ) {
        const usernameSnapshot = await getDoc(doc(db, "usernames", usernameLower));
        if (
            usernameSnapshot.exists() &&
            usernameSnapshot.data().uid === user.uid
        ) {
            publicData.username = usernameLower;
            publicData.usernameLower = usernameLower;
        }
    }

    await setDoc(doc(db, "publicProfiles", user.uid), publicData, { merge: true });
}

/* ============================================================
   ROUTE AUTHENTICATED USER
   ============================================================ */

async function routeAuthenticatedUser(user) {
    if (!user || pageLeaving) return;

    if (routingUid === user.uid && routingPromise) {
        return routingPromise;
    }

    routingUid = user.uid;

    routingPromise = (async () => {
        setLoading(true);

        showMessage(
            "Preparing your IQRANIX account...",
            "success"
        );

        try {
            const userRef = doc(db, "users", user.uid);
            const snapshot = await getDoc(userRef);

            if (pageLeaving) return;

            if (!snapshot.exists()) {
                console.log("New IQRANIX user.");

                pageLeaving = true;
                window.location.replace("create-username.html");
                return;
            }

            const profile = snapshot.data();

            if (
                typeof profile.username !== "string" ||
                !profile.username.trim()
            ) {
                console.log("Username setup required.");

                pageLeaving = true;
                window.location.replace("create-username.html");
                return;
            }

            console.log(
                "IQRANIX profile verified:",
                profile.username
            );

            try {
                await ensurePublicProfile(user, profile);
            } catch (syncError) {
                console.warn("Public profile backfill deferred:", syncError);
            }

            pageLeaving = true;
            window.location.replace("index.html");

        } catch (error) {
            console.error("Profile verification failed:", error);

            routingUid = null;
            routingPromise = null;

            setLoading(false);

            showMessage(
                "Unable to verify your profile. " +
                getFriendlyError(error)
            );
        }
    })();

    return routingPromise;
}

/* ============================================================
   GOOGLE SIGN-IN — POPUP
   ============================================================ */

async function googleLogin() {
    if (googleButton?.disabled) return;

    try {
        setLoading(true);

        showMessage("Opening Google sign-in...", "success");

        const provider = new GoogleAuthProvider();

        provider.setCustomParameters({
            prompt: "select_account"
        });

        const result = await signInWithPopup(auth, provider);

        console.log(
            "Google authentication successful:",
            result.user.uid
        );

        await routeAuthenticatedUser(result.user);

    } catch (error) {
        console.error("Google sign-in failed:", error);

        setLoading(false);
        showMessage(getFriendlyError(error));
    }
}

if (googleButton) {
    googleButton.addEventListener("click", googleLogin);
}

/* ============================================================
   EMAIL / PASSWORD LOGIN
   ============================================================ */

if (loginForm) {
    loginForm.addEventListener("submit", async event => {
        event.preventDefault();

        const email =
            document.getElementById("email")?.value.trim() || "";

        const password =
            document.getElementById("password")?.value || "";

        if (!email || !password) {
            showMessage("Enter your email and password.");
            return;
        }

        try {
            setLoading(true);

            showMessage("Signing you in...", "success");

            const result = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            await routeAuthenticatedUser(result.user);

        } catch (error) {
            setLoading(false);
            showMessage(getFriendlyError(error));
        }
    });
}

/* ============================================================
   CREATE EMAIL / PASSWORD ACCOUNT
   ============================================================ */

if (signupButton) {
    signupButton.addEventListener("click", async () => {
        const email =
            document.getElementById("email")?.value.trim() || "";

        const password =
            document.getElementById("password")?.value || "";

        if (!email) {
            showMessage("Enter your email address first.");
            return;
        }

        if (!password || password.length < 6) {
            showMessage("Password must contain at least 6 characters.");
            return;
        }

        try {
            setLoading(true);

            showMessage("Creating your IQRANIX account...", "success");

            const result = await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

            await routeAuthenticatedUser(result.user);

        } catch (error) {
            setLoading(false);
            showMessage(getFriendlyError(error));
        }
    });
}

/* ============================================================
   FORGOT PASSWORD
   ============================================================ */

if (forgotButton) {
    forgotButton.addEventListener("click", async () => {
        const email =
            document.getElementById("email")?.value.trim() || "";

        if (!email) {
            showMessage("Enter your email address first.");
            return;
        }

        try {
            setLoading(true);

            showMessage("Sending password reset email...", "success");

            await sendPasswordResetEmail(auth, email);

            setLoading(false);

            showMessage(
                "Password reset email sent. Check your inbox.",
                "success"
            );

        } catch (error) {
            setLoading(false);
            showMessage(getFriendlyError(error));
        }
    });
}

/* ============================================================
   RESTORE EXISTING AUTHENTICATED SESSION
   ============================================================ */

onAuthStateChanged(
    auth,
    user => {
        if (user && !pageLeaving) {
            console.log(
                "IQRANIX authenticated session restored:",
                user.uid
            );

            routeAuthenticatedUser(user);
        }
    },
    error => {
        console.error("Authentication state error:", error);
        showMessage(getFriendlyError(error));
    }
);

console.log("IQRANIX login system initialized.");
