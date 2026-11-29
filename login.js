
// ============================================================
// IQRANIX — ADVANCED LOGIN / AUTHENTICATION
// Google Redirect + Email/Password
// Firebase JS SDK 12.17.1
// Firestore Profile Verification
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    GoogleAuthProvider,
    signInWithRedirect,
    getRedirectResult,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    sendPasswordResetEmail,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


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
// STATE
// ============================================================

let redirectProcessing = true;
let routingUid = null;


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
// FIREBASE ERROR HANDLER
// ============================================================

function getFriendlyError(error) {

    console.error("IQRANIX Authentication Error:", error);

    switch (error?.code) {

        case "auth/invalid-email":
            return "Please enter a valid email address.";

        case "auth/user-not-found":
            return "No account was found with this email.";

        case "auth/wrong-password":
        case "auth/invalid-credential":
            return "The email or password is incorrect.";

        case "auth/email-already-in-use":
            return "An account already exists with this email.";

        case "auth/weak-password":
            return "Please choose a stronger password.";

        case "auth/unauthorized-domain":
            return "This domain is not authorized in Firebase.";

        case "auth/operation-not-allowed":
            return "This sign-in method is not enabled in Firebase.";

        case "auth/network-request-failed":
            return "Network connection failed. Check your internet.";

        case "auth/too-many-requests":
            return "Too many attempts. Please wait and try again.";

        case "auth/web-storage-unsupported":
            return "Your browser is blocking authentication storage.";

        case "auth/redirect-operation-pending":
            return "A sign-in operation is already in progress.";

        case "auth/popup-blocked":
            return "The browser blocked the authentication window.";

        case "auth/popup-closed-by-user":
            return "Google sign-in was cancelled.";

        case "auth/invalid-api-key":
            return "The Firebase API key is invalid.";

        case "permission-denied":
            return "Firestore permissions denied access to your profile.";

        default:
            return error?.message || "Something went wrong. Please try again.";

    }

}


// ============================================================
// CHECK USER PROFILE AND ROUTE
// ============================================================

async function routeAuthenticatedUser(user) {

    if (!user) return;

    if (routingUid === user.uid) return;

    routingUid = user.uid;

    setLoading(true);

    showMessage("Preparing your IQRANIX account...", "success");

    try {

        const userRef = doc(db, "users", user.uid);

        const userSnapshot = await getDoc(userRef);

        if (!userSnapshot.exists()) {

            console.log("New IQRANIX user. Username required.");

            window.location.replace("create-username.html");

            return;
        }

        const profile = userSnapshot.data();

        const username = profile.username;

        if (
            typeof username !== "string" ||
            !username.trim()
        ) {

            console.log("User profile has no username.");

            window.location.replace("create-username.html");

            return;
        }

        console.log("Existing IQRANIX profile:", username);

        window.location.replace("index.html");

    } catch (error) {

        console.error("Profile Verification Error:", error);

        routingUid = null;

        setLoading(false);

        showMessage(
            "We could not verify your IQRANIX profile. " +
            getFriendlyError(error)
        );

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

        console.error("Google Sign-In Error:", error);

        setLoading(false);

        showMessage(getFriendlyError(error));

    }

}


if (googleButton) {

    googleButton.addEventListener("click", googleLogin);

}


// ============================================================
// PROCESS GOOGLE REDIRECT
// ============================================================

async function processGoogleRedirect() {

    try {

        const result = await getRedirectResult(auth);

        if (result?.user) {

            console.log(
                "Google authentication successful:",
                result.user.uid
            );

            await routeAuthenticatedUser(result.user);

        } else if (auth.currentUser) {

            // Existing authenticated user returning to login page.
            await routeAuthenticatedUser(auth.currentUser);

        }

    } catch (error) {

        console.error("Google Redirect Error:", error);

        setLoading(false);

        showMessage(getFriendlyError(error));

    } finally {

        redirectProcessing = false;

    }

}


// ============================================================
// EMAIL / PASSWORD LOGIN
// ============================================================

if (loginForm) {

    loginForm.addEventListener("submit", async (event) => {

        event.preventDefault();

        const email =
            document.getElementById("email")?.value.trim() || "";

        const password =
            document.getElementById("password")?.value || "";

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

            console.log("Email authentication successful.");

            await routeAuthenticatedUser(result.user);

        } catch (error) {

            setLoading(false);

            showMessage(getFriendlyError(error));

        }

    });

}


// ============================================================
// CREATE EMAIL / PASSWORD ACCOUNT
// ============================================================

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

        if (!password) {

            showMessage("Enter a password first.");

            return;

        }

        if (password.length < 6) {

            showMessage("Password must contain at least 6 characters.");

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
                "New Firebase account created:",
                result.user.uid
            );

            await routeAuthenticatedUser(result.user);

        } catch (error) {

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

        const email =
            document.getElementById("email")?.value.trim() || "";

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

            // Wait until redirect processing finishes.
            if (!redirectProcessing) {

                routeAuthenticatedUser(user);

            }

        } else {

            console.log("IQRANIX: No authenticated user.");

        }

    },

    (error) => {

        console.error("Authentication State Error:", error);

        showMessage(getFriendlyError(error));

    }

);


// ============================================================
// START REDIRECT PROCESSING
// ============================================================

processGoogleRedirect();


// ============================================================
// END OF IQRANIX AUTHENTICATION
// ============================================================
