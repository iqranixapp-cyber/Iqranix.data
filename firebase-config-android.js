
/* ============================================================
   IQRANIX — ANDROID FIREBASE CONFIGURATION
   Firebase SDK 12.17.1
   Capacitor 8

   Includes:
   - Firebase authentication
   - Firestore
   - FCM token registration
   - Token refresh handling
   - Permission change handling
   - Authentication-aware registration
============================================================ */

import { Capacitor } from "@capacitor/core";

import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";

import {
    initializeAuth,
    indexedDBLocalPersistence,
    browserLocalPersistence,
    browserPopupRedirectResolver,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    getFirestore,
    doc,
    setDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

import {
    FirebaseMessaging
} from "@capacitor-firebase/messaging";

/* ============================================================
   1. FIREBASE CONFIGURATION
============================================================ */

const firebaseConfig = {
    apiKey: "AIzaSyACoqjK_khqp0yUxbmOG5rRezVJ8qdQZas",
    authDomain: "iqranix.firebaseapp.com",
    projectId: "iqranix",
    storageBucket: "iqranix.firebasestorage.app",
    messagingSenderId: "1078213163565",
    appId: "1:1078213163565:web:58d4da2a1d68bb6b19d6a4",
    measurementId: "G-PKVQ3070SY"
};

/* ============================================================
   2. INITIALIZE FIREBASE
============================================================ */

const app = initializeApp(firebaseConfig);

const isNative = Capacitor.isNativePlatform();

const isAndroid =
    isNative &&
    Capacitor.getPlatform() === "android";

const auth = initializeAuth(
    app,
    isNative
        ? {
            persistence: indexedDBLocalPersistence
        }
        : {
            persistence: browserLocalPersistence,
            popupRedirectResolver: browserPopupRedirectResolver
        }
);

const db = getFirestore(app);

/* ============================================================
   3. FCM REGISTRATION STATE
============================================================ */

let currentUser = null;
let currentToken = null;
let pendingToken = null;

let registrationInProgress = false;
let bridgeReady = false;

/* ============================================================
   4. SAVE DEVICE TOKEN
============================================================ */

async function saveDeviceToken(uid, token) {

    if (!uid || !token || !isAndroid) {
        return false;
    }

    const tokenReference = doc(
        db,
        "users",
        uid,
        "fcmTokens",
        token
    );

    await setDoc(
        tokenReference,
        {
            token: token,
            platform: "android",
            active: true,
            app: "iqranix",
            updatedAt: serverTimestamp()
        },
        {
            merge: true
        }
    );

    currentToken = token;

    console.log(
        "[IQRANIX] FCM token successfully saved to Firestore."
    );

    return true;
}

/* ============================================================
   5. REGISTER CURRENT DEVICE
============================================================ */

async function registerCurrentDevice() {

    if (!isAndroid || !currentUser || !bridgeReady) {
        return false;
    }

    if (registrationInProgress) {
        return false;
    }

    registrationInProgress = true;

    try {

        const permission =
            await FirebaseMessaging.checkPermissions();

        if (permission.receive !== "granted") {

            console.log(
                "[IQRANIX] FCM permission has not been granted."
            );

            return false;
        }

        let token = pendingToken;

        pendingToken = null;

        if (!token) {

            const result =
                await FirebaseMessaging.getToken();

            token = result?.token;
        }

        if (!token) {
            throw new Error("FCM token was empty.");
        }

        return await saveDeviceToken(
            currentUser.uid,
            token
        );

    } catch (error) {

        console.error(
            "[IQRANIX] FCM registration failed:",
            error
        );

        return false;

    } finally {

        registrationInProgress = false;

        // Process a token refresh that arrived during registration.
        if (pendingToken && currentUser) {
            registerCurrentDevice();
        }
    }
}

/* ============================================================
   6. HANDLE TOKEN REFRESH
============================================================ */

window.addEventListener(
    "iqranixFCMTokenReceived",
    event => {

        const token = event.detail?.token;

        if (!token) {
            return;
        }

        pendingToken = token;

        console.log("[IQRANIX] FCM token refresh received.");

        if (currentUser && bridgeReady) {
            registerCurrentDevice();
        }
    }
);

/* ============================================================
   7. HANDLE PERMISSION CHANGES
============================================================ */

window.addEventListener(
    "iqranixNotificationPermissionChanged",
    event => {

        const permission = event.detail?.remote;

        if (
            permission?.receive === "granted" &&
            currentUser
        ) {
            registerCurrentDevice();
        }
    }
);

/* ============================================================
   8. HANDLE BRIDGE INITIALIZATION
============================================================ */

window.addEventListener(
    "iqranixNativeNotificationsReady",
    event => {

        if (!isAndroid) {
            return;
        }

        bridgeReady =
            event.detail?.available === true &&
            event.detail?.messagingAvailable === true;

        console.log(
            "[IQRANIX] Notification bridge status:",
            bridgeReady
        );

        if (bridgeReady && currentUser) {
            registerCurrentDevice();
        }
    }
);

/* ============================================================
   9. AUTHENTICATION STATE
============================================================ */

if (isAndroid) {

    onAuthStateChanged(
        auth,
        user => {

            currentUser = user || null;

            if (!currentUser) {

                currentToken = null;

                console.log(
                    "[IQRANIX] No authenticated user for FCM registration."
                );

                return;
            }

            console.log(
                "[IQRANIX] Authenticated user detected:",
                currentUser.uid
            );

            if (bridgeReady) {
                registerCurrentDevice();
            }
        }
    );
}

/* ============================================================
   10. PUBLIC FCM API
============================================================ */

window.IQRANIXFCM = {

    registerDevice: registerCurrentDevice,

    getStatus() {

        return {
            native: isNative,
            android: isAndroid,
            bridgeReady,
            authenticated: !!currentUser,
            registered: !!currentToken
        };
    }

};

/* ============================================================
   11. EXPORT FIREBASE INSTANCES
============================================================ */

export {
    app,
    auth,
    db
};

console.log(
    "IQRANIX Firebase initialized:",
    isAndroid ? "Android" : isNative ? "Native" : "Browser"
);
