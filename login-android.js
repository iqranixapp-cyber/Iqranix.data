/* ============================================================
   IQRANIX — ANDROID LOGIN
   Native Google Authentication

   Capacitor 8.7.1
   Firebase Authentication 12.17.1
   @capacitor-firebase/authentication 8.7.0

   Google Sign-In:
   - Android: Google Credential Manager
   - Browser: Firebase Google popup
   - Firebase JS SDK receives Google ID token
   - Native Firebase authentication remains skipped

   Midnight Navy + Champagne Gold
============================================================ */

import { Capacitor } from "@capacitor/core";

import {
    FirebaseAuthentication
} from "@capacitor-firebase/authentication";

import {
    auth,
    db
} from "./firebase-config-android.js";

import {
    GoogleAuthProvider,
    signInWithCredential,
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


const isNative = Capacitor.isNativePlatform();


/* ============================================================
   ELEMENTS
============================================================ */

const elements = {
    google: document.getElementById("google-login"),
    form: document.getElementById("login-form"),
    signup: document.getElementById("signup-btn"),
    forgot: document.getElementById("forgot-password"),
    login: document.getElementById("login-btn"),
    message: document.getElementById("message")
};


/* ============================================================
   MESSAGE HANDLING
============================================================ */

function showMessage(message, type = "error") {
    if (!elements.message) return;

    elements.message.textContent = message;
    elements.message.className = `message ${type}`;
    elements.message.style.display = "block";
}

function clearMessage() {
    if (!elements.message) return;

    elements.message.textContent = "";
    elements.message.style.display = "none";
}

function setLoading(button, loading, originalText) {
    if (!button) return;

    button.disabled = loading;

    button.textContent = loading
        ? "Please wait..."
        : originalText;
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
   USER PROFILE ROUTING
============================================================ */

async function routeAuthenticatedUser(user) {
    if (!user) return;

    try {
        const userRef = doc(db, "users", user.uid);

        const snapshot = await getDoc(userRef);

        if (
            !snapshot.exists() ||
            !snapshot.data().username
        ) {
            window.location.replace("create-username.html");
            return;
        }

        try {
            await ensurePublicProfile(user, snapshot.data());
        } catch (syncError) {
            console.warn("Public profile backfill deferred:", syncError);
        }

        window.location.replace("index.html");

    } catch (error) {
        console.error("Profile routing error:", error);

        showMessage(
            "Signed in, but your profile could not be checked. Please try again."
        );
    }
}


/* ============================================================
   GOOGLE SIGN-IN
============================================================ */

async function googleSignIn() {
    clearMessage();

    const button = elements.google;

    const originalText =
        button?.textContent || "Continue with Google";

    try {
        setLoading(button, true, originalText);

        if (isNative) {

            /*
             * ANDROID:
             * Use Google Credential Manager.
             *
             * Native Firebase authentication is skipped
             * because skipNativeAuth is true.
             *
             * The returned Google ID token is exchanged
             * through the Firebase JavaScript SDK.
             */

            const result =
                await FirebaseAuthentication.signInWithGoogle({
                    useCredentialManager: false
                });

            const idToken = result.credential?.idToken;

            if (!idToken) {
                console.error(
                    "Google authentication returned no ID token:",
                    result
                );

                throw new Error(
                    "Google sign-in did not return an ID token. Please try again."
                );
            }

            /*
             * CREATE FIREBASE GOOGLE CREDENTIAL
             */

            const credential =
                GoogleAuthProvider.credential(idToken);

            /*
             * AUTHENTICATE WITH FIREBASE JAVASCRIPT SDK
             */

            const userCredential =
                await signInWithCredential(
                    auth,
                    credential
                );

            console.log(
                "IQRANIX Android Google authentication successful."
            );

            await routeAuthenticatedUser(
                userCredential.user
            );

        } else {

            /*
             * BROWSER GOOGLE SIGN-IN
             */

            const provider = new GoogleAuthProvider();

            const userCredential =
                await signInWithPopup(auth, provider);

            console.log(
                "IQRANIX browser Google authentication successful."
            );

            await routeAuthenticatedUser(
                userCredential.user
            );
        }

    } catch (error) {

        console.error(
            "Google sign-in error:",
            error
        );

        let message =
            error.message ||
            "Google sign-in failed. Please try again.";

        if (
            error.code === "auth/invalid-credential" ||
            error.code === "auth/operation-not-allowed"
        ) {
            message =
                "Google sign-in could not be completed. Please check the Firebase Google sign-in configuration.";
        }

        if (
            error.code === "SIGN_IN_CANCELED" ||
            error.code === "auth/popup-closed-by-user"
        ) {
            message = "Google sign-in was cancelled.";
        }

        showMessage(message);

    } finally {

        setLoading(
            button,
            false,
            originalText
        );
    }
}

elements.google?.addEventListener(
    "click",
    googleSignIn
);


/* ============================================================
   EMAIL LOGIN
============================================================ */

elements.form?.addEventListener(
    "submit",
    async event => {

        event.preventDefault();

        clearMessage();

        const emailInput =
            elements.form.querySelector('[name="email"]') ||
            document.getElementById("email");

        const passwordInput =
            elements.form.querySelector('[name="password"]') ||
            document.getElementById("password");

        const email = emailInput?.value.trim();

        const password = passwordInput?.value;

        if (!email || !password) {
            showMessage(
                "Please enter your email and password."
            );

            return;
        }

        const button = elements.login;

        const originalText =
            button?.textContent || "Login";

        try {

            setLoading(
                button,
                true,
                originalText
            );

            const result =
                await signInWithEmailAndPassword(
                    auth,
                    email,
                    password
                );

            await routeAuthenticatedUser(
                result.user
            );

        } catch (error) {

            console.error(
                "Email login error:",
                error
            );

            showMessage(
                error.code === "auth/invalid-credential"
                    ? "Incorrect email or password."
                    : error.message || "Unable to sign in."
            );

        } finally {

            setLoading(
                button,
                false,
                originalText
            );
        }
    }
);


/* ============================================================
   ACCOUNT SIGN-UP
============================================================ */

elements.signup?.addEventListener(
    "click",
    async event => {

        event.preventDefault();

        clearMessage();

        const emailInput =
            elements.form?.querySelector('[name="email"]') ||
            document.getElementById("email");

        const passwordInput =
            elements.form?.querySelector('[name="password"]') ||
            document.getElementById("password");

        const email = emailInput?.value.trim();

        const password = passwordInput?.value;

        if (!email || !password) {

            showMessage(
                "Enter your email and password to create an account."
            );

            return;
        }

        if (password.length < 6) {

            showMessage(
                "Your password must contain at least 6 characters."
            );

            return;
        }

        const originalText =
            elements.signup.textContent;

        try {

            setLoading(
                elements.signup,
                true,
                originalText
            );

            const result =
                await createUserWithEmailAndPassword(
                    auth,
                    email,
                    password
                );

            await routeAuthenticatedUser(
                result.user
            );

        } catch (error) {

            console.error(
                "Account creation error:",
                error
            );

            showMessage(
                error.code === "auth/email-already-in-use"
                    ? "This email already has an account. Please log in."
                    : error.message || "Unable to create your account."
            );

        } finally {

            setLoading(
                elements.signup,
                false,
                originalText
            );
        }
    }
);


/* ============================================================
   PASSWORD RESET
============================================================ */

elements.forgot?.addEventListener(
    "click",
    async event => {

        event.preventDefault();

        clearMessage();

        const emailInput =
            elements.form?.querySelector('[name="email"]') ||
            document.getElementById("email");

        const email = emailInput?.value.trim();

        if (!email) {

            showMessage(
                "Enter your email address first."
            );

            emailInput?.focus();

            return;
        }

        try {

            await sendPasswordResetEmail(
                auth,
                email
            );

            showMessage(
                "Password reset instructions have been sent to your email.",
                "success"
            );

        } catch (error) {

            console.error(
                "Password reset error:",
                error
            );

            showMessage(
                error.message ||
                "Unable to send password reset email."
            );
        }
    }
);


/* ============================================================
   RESTORE AUTHENTICATION SESSION
============================================================ */

onAuthStateChanged(
    auth,
    user => {

        if (user) {
            routeAuthenticatedUser(user);
        }
    }
);


/* ============================================================
   INITIALIZATION
============================================================ */

console.log(
    "IQRANIX login initialized:",
    isNative
        ? "Native Android — Google Credential Manager enabled"
        : "Browser — Firebase Google popup"
);
