
// ============================================================
// IQRANIX — FIREBASE CONFIGURATION
// Firebase JS SDK 12.17.1
// Authentication + Cloud Firestore
// ============================================================

import {
    initializeApp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js";

import {
    getAuth
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    getFirestore
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";

// ============================================================
// FIREBASE PROJECT CONFIGURATION
// ============================================================

const firebaseConfig = {
    apiKey: "AIzaSyACoqjK_khqp0yUxbmOG5rRezVJ8qdQZas",
    authDomain: "iqranix.firebaseapp.com",
    projectId: "iqranix",
    storageBucket: "iqranix.firebasestorage.app",
    messagingSenderId: "1078213163565",
    appId: "1:1078213163565:web:58d4da2a1d68bb6b19d6a4",
    measurementId: "G-PKVQ3070SY"
};

// ============================================================
// INITIALIZE FIREBASE
// ============================================================

const app = initializeApp(firebaseConfig);

// ============================================================
// INITIALIZE AUTHENTICATION
// ============================================================

const auth = getAuth(app);

// ============================================================
// INITIALIZE CLOUD FIRESTORE
// ============================================================

const db = getFirestore(app);

// ============================================================
// EXPORT FIREBASE SERVICES
// ============================================================

export {
    app,
    auth,
    db
};

console.log("IQRANIX Firebase initialized successfully.");
