
/* =========================================================
   IQRANIX — FIREBASE CONFIGURATION
   Firebase SDK 12.17.1
   Authentication + Firestore
   ========================================================= */

import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";

import {
    initializeAuth,
    browserLocalPersistence,
    browserPopupRedirectResolver
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    getFirestore
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

/* FIREBASE PROJECT */

const firebaseConfig = {
    apiKey: "YOUR_EXACT_FIREBASE_API_KEY",
    authDomain: "iqranix.firebaseapp.com",
    projectId: "iqranix",
    storageBucket: "iqranix.firebasestorage.app",
    messagingSenderId: "1078213163565",
    appId: "1:1078213163565:web:58d4da2a1d68bb6b19d6a4",
    measurementId: "G-PKVQ3070SY"
};

/* INITIALIZE APP */

const app = initializeApp(firebaseConfig);

/* INITIALIZE AUTH */

const auth = initializeAuth(app, {
    persistence: browserLocalPersistence,
    popupRedirectResolver: browserPopupRedirectResolver
});

/* INITIALIZE FIRESTORE */

const db = getFirestore(app);

/* EXPORT */

export {
    app,
    auth,
    db
};

console.log("IQRANIX Firebase initialized successfully.");
