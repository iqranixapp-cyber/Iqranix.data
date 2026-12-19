
/* ============================================================
   IQRANIX — ANDROID LOGIN
   Native Google Authentication + Firebase JS SDK
   Website login remains in the original login.js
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
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


const elements = {
    google: document.getElementById("google-login"),
    form: document.getElementById("login-form"),
    signup: document.getElementById("signup-btn"),
    forgot: document.getElementById("forgot-password"),
    login: document.getElementById("login-btn"),
    message: document.getElementById("message")
};

const isNative = Capacitor.isNativePlatform();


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
    button.textContent = loading ? "Please wait..." : originalText;
}


/* ============================================================
   AUTHENTICATED USER ROUTING
============================================================ */

async function routeAuthenticatedUser(user) {
    if (!user) return;

    try {
        const userRef = doc(db, "users", user.uid);
        const snapshot = await getDoc(userRef);

        if (!snapshot.exists()) {
            window.location.replace("create-username.html");
            return;
        }

        const userData = snapshot.data();

        if (!userData.username) {
            window.location.replace("create-username.html");
            return;
        }

        window.location.replace("index.html");

    } catch (error) {
        console.error("Profile routing error:", error);
        showMessage(
            "Your account is signed in, but your profile could not be checked. Please try again."
        );
    }
}


/* ============================================================
   GOOGLE SIGN-IN
============================================================ */

async function googleSignIn() {
    clearMessage();

    const button = elements.google;
    const originalText = button?.textContent || "Continue with Google";

    try {
        setLoading(button, true, originalText);

        if (isNative) {
            // Native Android Google sign-in
            const result =
                await FirebaseAuthentication.signInWithGoogle();

            const idToken = result.credential?.idToken;

            if (!idToken) {
                throw new Error(
                    "Google did not return an ID token. Please try again."
                );
            }

            const credential =
                GoogleAuthProvider.credential(idToken);

            const userCredential =
                await signInWithCredential(auth, credential);

            await routeAuthenticatedUser(userCredential.user);

        } else {
            // Existing browser Google popup
            const provider = new GoogleAuthProvider();

            const userCredential =
                await signInWithPopup(auth, provider);

            await routeAuthenticatedUser(userCredential.user);
        }

    } catch (error) {
        console.error("Google sign-in error:", error);

        showMessage(
            error.message || "Google sign-in failed. Please try again."
        );

    } finally {
        setLoading(button, false, originalText);
    }
}

elements.google?.addEventListener("click", googleSignIn);


/* ============================================================
   EMAIL AND PASSWORD LOGIN
============================================================ */

elements.form?.addEventListener("submit", async event => {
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
        showMessage("Please enter your email and password.");
        return;
    }

    const button = elements.login;
    const originalText = button?.textContent || "Login";

    try {
        setLoading(button, true, originalText);

        const result = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        await routeAuthenticatedUser(result.user);

    } catch (error) {
        console.error("Email login error:", error);

        showMessage(
            error.code === "auth/invalid-credential"
                ? "Incorrect email or password."
                : error.message || "Unable to sign in."
        );

    } finally {
        setLoading(button, false, originalText);
    }
});


/* ============================================================
   ACCOUNT CREATION
============================================================ */

elements.signup?.addEventListener("click", async event => {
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
        showMessage("Enter your email and password to create an account.");
        return;
    }

    if (password.length < 6) {
        showMessage("Your password must contain at least 6 characters.");
        return;
    }

    const originalText = elements.signup.textContent;

    try {
        setLoading(elements.signup, true, originalText);

        const result = await createUserWithEmailAndPassword(
            auth,
            email,
            password
        );

        await routeAuthenticatedUser(result.user);

    } catch (error) {
        console.error("Account creation error:", error);

        showMessage(
            error.code === "auth/email-already-in-use"
                ? "This email already has an account. Please log in."
                : error.message || "Unable to create your account."
        );

    } finally {
        setLoading(elements.signup, false, originalText);
    }
});


/* ============================================================
   PASSWORD RESET
============================================================ */

elements.forgot?.addEventListener("click", async event => {
    event.preventDefault();
    clearMessage();

    const emailInput =
        elements.form?.querySelector('[name="email"]') ||
        document.getElementById("email");

    const email = emailInput?.value.trim();

    if (!email) {
        showMessage("Enter your email address first.");
        emailInput?.focus();
        return;
    }

    try {
        await sendPasswordResetEmail(auth, email);

        showMessage(
            "Password reset instructions have been sent to your email.",
            "success"
        );

    } catch (error) {
        console.error("Password reset error:", error);

        showMessage(
            error.message || "Unable to send password reset email."
        );
    }
});


/* ============================================================
   RESTORE EXISTING AUTHENTICATION SESSION
============================================================ */

onAuthStateChanged(auth, user => {
    if (user) {
        routeAuthenticatedUser(user);
    }
});


console.log(
    "IQRANIX Android login initialized:",
    isNative ? "Native Android" : "Browser"
);
