
/* =========================================================
   IQRANIX — FIREBASE CONFIGURATION
   Firebase JS SDK 12.17.1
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

const firebaseConfig = {
    apiKey: "AIzaSyACoqjK_khqp0yUxbmOG5rRezVJ8qdQZas",
    authDomain: "iqranix.firebaseapp.com",
    projectId: "iqranix",
    storageBucket: "iqranix.firebasestorage.app",
    messagingSenderId: "1078213163565",
    appId: "1:1078213163565:web:58d4da2a1d68bb6b19d6a4",
    measurementId: "G-PKVQ3070SY"
};

const app = initializeApp(firebaseConfig);

const auth = initializeAuth(app, {
    persistence: browserLocalPersistence,
    popupRedirectResolver: browserPopupRedirectResolver
});

const db = getFirestore(app);

export { app, auth, db };

console.log("IQRANIX Firebase initialized successfully.");
