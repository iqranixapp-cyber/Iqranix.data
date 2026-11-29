
// ============================================================
// IQRANIX — LOGIN / AUTHENTICATION
// Google Redirect + Email/Password
// Firebase JS SDK 12.17.1
// ============================================================

import { auth } from "./firebase-config.js";

import {
    GoogleAuthProvider,
    signInWithRedirect,
    getRedirectResult,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";


// ============================================================
// ELEMENTS
// ============================================================

const googleButton = document.getElementById("google-login");
const loginForm = document.getElementById("login-form");
const signupButton = document.getElementById("signup-btn");
const forgotButton = document.getElementById("forgot-password");
const loginButton = document.getElementById("login-btn");
const message = document.getElementById("message");


// ============================================================
// MESSAGE HANDLER
// ============================================================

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


// ============================================================
// LOADING HANDLER
// ============================================================

function setLoading(isLoading) {

    [
        googleButton,
        loginButton,
        signupButton,
        forgotButton
    ].forEach(button => {
        if (button) {
            button.disabled = isLoading;
        }
    });

}


// ============================================================
// REDIRECT TO IQRANIX
// ============================================================

function redirectToApp() {

    window.location.replace("index.html");

}


// ============================================================
// FIREBASE ERROR HANDLER
// ============================================================

function getFriendlyError(error) {

    console.error("Firebase Authentication Error:", error);

    switch (error?.code) {

        case "auth/invalid-email":
            return "Please enter a valid email address.";

        case "auth/user-not-found":
            return "No IQRANIX account was found with this email.";

        case "auth/wrong-password":
        case "auth/invalid-credential":
            return "The email or password is incorrect.";

        case "auth/email-already-in-use":
            return "An account already exists with this email.";

        case "auth/weak-password":
            return "Please choose a stronger password.";

        case "auth/unauthorized-domain":
            return "This website is not authorized in Firebase. Check your Authorized Domains.";

        case "auth/operation-not-allowed":
            return "This sign-in method is not enabled in Firebase.";

        case "auth/network-request-failed":
            return "Network connection failed. Check your internet connection.";

        case "auth/too-many-requests":
            return "Too many attempts. Please wait and try again.";

        case "auth/web-storage-unsupported":
            return "Your browser is blocking the storage required for sign-in.";

        case "auth/redirect-operation-pending":
            return "A sign-in operation is already in progress.";

        case "auth/popup-blocked":
            return "The browser blocked the authentication window.";

        case "auth/popup-closed-by-user":
            return "Google sign-in was cancelled.";

        case "auth/invalid-api-key":
            return "The Firebase API key is invalid.";

        case "auth/argument-error":
            return "Firebase received an invalid authentication argument. Check the Firebase configuration and sign-in setup.";

        case "auth/app-not-authorized":
            return "This application is not authorized to use the Firebase project.";

        case "auth/invalid-app-credential":
            return "Firebase could not validate the application credentials.";

        default:
            return error?.message || "Something went wrong. Please try again.";
    }

}


// ============================================================
// GOOGLE SIGN-IN
// ============================================================

async function googleLogin() {

    try {

        setLoading(true);

        showMessage("Connecting to Google...", "success");

        const provider = new GoogleAuthProvider();

        provider.setCustomParameters({
            prompt: "select_account"
        });

        await signInWithRedirect(auth, provider);

    } catch (error) {

        console.error("Google Sign-In Error:", {
            code: error.code,
            message: error.message,
            error
        });

        setLoading(false);

        showMessage(getFriendlyError(error));

    }

}


// ============================================================
// GOOGLE BUTTON EVENT
// ============================================================

if (googleButton) {

    googleButton.addEventListener("click", googleLogin);

}


// ============================================================
// PROCESS GOOGLE REDIRECT RESULT
// ============================================================

async function processGoogleRedirect() {

    try {

        const result = await getRedirectResult(auth);

        if (!result) {
            console.log("No Google redirect result.");
            return;
        }

        console.log(
            "Google sign-in successful:",
            result.user
        );

        showMessage(
            `Welcome to IQRANIX, ${result.user.displayName || "User"}!`,
            "success"
        );

        redirectToApp();

    } catch (error) {

        console.error("Google Redirect Error:", {
            code: error.code,
            message: error.message,
            error
        });

        setLoading(false);

        showMessage(getFriendlyError(error));

    }

}


// Run redirect processing when login page loads
processGoogleRedirect();


// ============================================================
// EMAIL / PASSWORD LOGIN
// ============================================================

if (loginForm) {

    loginForm.addEventListener("submit", async (event) => {

        event.preventDefault();

        const email = document.getElementById("email")?.value.trim() || "";
        const password = document.getElementById("password")?.value || "";

        if (!email || !password) {

            showMessage("Please enter your email and password.");

            return;
        }

        setLoading(true);

        showMessage("Signing you in...", "success");

        try {

            const result = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            console.log(
                "Email sign-in successful:",
                result.user
            );

            showMessage("Signed in successfully!", "success");

            redirectToApp();

        } catch (error) {

            console.error("Email Sign-In Error:", error);

            setLoading(false);

            showMessage(getFriendlyError(error));

        }

    });

}


// ============================================================
// CREATE ACCOUNT
// ============================================================

if (signupButton) {

    signupButton.addEventListener("click", async () => {

        const email = document.getElementById("email")?.value.trim() || "";
        const password = document.getElementById("password")?.value || "";

        if (!email) {

            showMessage("Enter your email address first.");

            return;
        }

        if (!password) {

            showMessage("Enter a password first.");

            return;
        }

        if (password.length < 6) {

            showMessage("Password must be at least 6 characters.");

            return;
        }

        setLoading(true);

        showMessage("Creating your IQRANIX account...", "success");

        try {

            const result = await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

            console.log(
                "IQRANIX account created:",
                result.user
            );

            showMessage("Account created successfully!", "success");

            redirectToApp();

        } catch (error) {

            console.error("Account Creation Error:", error);

            setLoading(false);

            showMessage(getFriendlyError(error));

        }

    });

}


// ============================================================
// FORGOT PASSWORD
// ============================================================

if (forgotButton) {

    forgotButton.addEventListener("click", async () => {

        const email = document.getElementById("email")?.value.trim() || "";

        if (!email) {

            showMessage("Enter your email address first.");

            return;
        }

        setLoading(true);

        showMessage("Sending password reset email...", "success");

        try {

            await sendPasswordResetEmail(auth, email);

            setLoading(false);

            showMessage(
                "Password reset email sent. Check your inbox.",
                "success"
            );

        } catch (error) {

            console.error("Password Reset Error:", error);

            setLoading(false);

            showMessage(getFriendlyError(error));

        }

    });

}


// ============================================================
// AUTHENTICATION STATE MONITOR
// ============================================================

onAuthStateChanged(
    auth,

    (user) => {

        if (user) {

            console.log(
                "IQRANIX authenticated:",
                user.uid
            );

        } else {

            console.log(
                "IQRANIX: No authenticated user."
            );

        }

    },

    (error) => {

        console.error(
            "Authentication State Error:",
            error
        );

        showMessage(getFriendlyError(error));

    }
);


// ============================================================
// END OF IQRANIX LOGIN SYSTEM
// ============================================================
