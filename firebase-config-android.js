/* ============================================================
   IQRANIX — ANDROID FIREBASE CONFIGURATION
   Firebase SDK 12.17.1
   Capacitor 8

   Includes:
   - Existing Firebase authentication
   - Existing Firestore initialization
   - Android FCM token registration
   - Automatic token refresh handling
   - Per-user device token storage
============================================================ */

import { Capacitor } from "@capacitor/core";

import {
    initializeApp
} from "firebase/app";

import {
    initializeAuth,
    indexedDBLocalPersistence,
    browserLocalPersistence,
    browserPopupRedirectResolver,
    onAuthStateChanged
} from "firebase/auth";

import {
    getFirestore,
    doc,
    setDoc,
    serverTimestamp
} from "firebase/firestore";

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
   3. FCM DEVICE TOKEN REGISTRATION
============================================================ */

let currentUser = null;
let currentToken = null;
let registrationInProgress = false;
let pendingToken = null;

const isAndroid =
    isNative &&
    Capacitor.getPlatform() === "android";


/* ============================================================
   4. SAVE TOKEN TO AUTHENTICATED USER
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
            token,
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
        "[IQRANIX] FCM device token registered."
    );

    return true;
}


/* ============================================================
   5. GET AND REGISTER CURRENT TOKEN
============================================================ */

async function registerCurrentDevice() {

    if (!isAndroid || !currentUser) {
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
                "[IQRANIX] FCM permission not granted."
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
            throw new Error(
                "Firebase did not return an FCM token."
            );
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

        if (currentUser) {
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
   8. FIREBASE AUTHENTICATION STATE
============================================================ */

if (isAndroid) {

    onAuthStateChanged(
        auth,
        user => {

            currentUser = user || null;

            if (!currentUser) {

                console.log(
                    "[IQRANIX] No authenticated user for FCM registration."
                );

                return;
            }

            console.log(
                "[IQRANIX] Registering device for authenticated user."
            );

            registerCurrentDevice();
        }
    );
}


/* ============================================================
   9. PUBLIC FCM REGISTRATION API
============================================================ */

window.IQRANIXFCM = {

    registerDevice: registerCurrentDevice,

    getStatus() {
        return {
            native: isNative,
            android: isAndroid,
            authenticated: !!currentUser,
            registered: !!currentToken
        };
    }

};


/* ============================================================
   10. EXPORT FIREBASE INSTANCES
============================================================ */

export {
    app,
    auth,
    db
};

console.log(
    "IQRANIX Firebase initialized:",
    isNative ? "Android" : "Browser"
);
