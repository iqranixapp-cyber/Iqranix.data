
// ============================================================
// IQRANIX — USERNAME REGISTRATION
// Firebase JS SDK 12.17.1
// Google & Email Authentication
// Firestore Username Availability + Registration
// ============================================================

import { auth, db } from "./firebase-config.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
    doc,
    getDoc,
    runTransaction,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


// ============================================================
// DOM ELEMENTS
// ============================================================

const usernameForm = document.getElementById("username-form");
const usernameInput = document.getElementById("username");
const displayNameInput = document.getElementById("display-name");

const usernameFeedback = document.getElementById("username-feedback");
const inputStatus = document.getElementById("input-status");
const message = document.getElementById("message");

const createButton = document.getElementById("create-username-btn");

const profileAvatar = document.getElementById("profile-avatar");
const profileName = document.getElementById("profile-name");
const profileEmail = document.getElementById("profile-email");


// ============================================================
// CONFIGURATION
// ============================================================

const MIN_USERNAME_LENGTH = 3;
const MAX_USERNAME_LENGTH = 20;
const MAX_DISPLAY_NAME_LENGTH = 50;

const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

let currentUser = null;
let checkingUsername = false;
let usernameAvailable = false;
let checkedUsername = "";

let debounceTimer = null;
let checkRequestId = 0;
let registrationInProgress = false;


// ============================================================
// MESSAGE HANDLER
// ============================================================

function showMessage(text, type = "info") {
    if (!message) return;

    message.textContent = text;
    message.className = "message";

    if (text) {
        message.classList.add(type);
    }
}


// ============================================================
// USERNAME FEEDBACK
// ============================================================

function setUsernameFeedback(text, type = "") {
    if (!usernameFeedback) return;

    usernameFeedback.textContent = text;
    usernameFeedback.className = "username-feedback";

    if (type) {
        usernameFeedback.classList.add(type);
    }
}


function setInputStatus(text, type = "") {
    if (!inputStatus) return;

    inputStatus.textContent = text;
    inputStatus.className = "input-status";

    if (type) {
        inputStatus.classList.add(type);
    }
}


function updateButton() {
    if (!createButton) return;

    const valid =
        USERNAME_PATTERN.test(usernameInput.value.trim());

    createButton.disabled =
        !currentUser ||
        !valid ||
        !usernameAvailable ||
        checkingUsername ||
        registrationInProgress;
}


// ============================================================
// PROFILE PREVIEW
// ============================================================

function updateProfilePreview(user) {
    if (profileName) {
        profileName.textContent =
            user.displayName || "IQRANIX Member";
    }

    if (profileEmail) {
        profileEmail.textContent =
            user.email || "Email unavailable";
    }

    if (displayNameInput && user.displayName) {
        displayNameInput.value = user.displayName;
    }

    if (profileAvatar) {
        profileAvatar.replaceChildren();

        if (user.photoURL) {
            const image = document.createElement("img");

            image.src = user.photoURL;
            image.alt = "Profile photo";
            image.referrerPolicy = "no-referrer";

            image.onerror = () => {
                profileAvatar.innerHTML =
                    '<i class="fa-solid fa-user"></i>';
            };

            profileAvatar.appendChild(image);
        } else {
            profileAvatar.innerHTML =
                '<i class="fa-solid fa-user"></i>';
        }
    }
}


// ============================================================
// CHECK EXISTING USER PROFILE
// ============================================================

async function checkExistingProfile(user) {
    try {
        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (!userSnapshot.exists()) {
            return false;
        }

        const profile = userSnapshot.data();

        if (
            typeof profile.username === "string" &&
            profile.username.trim().length > 0
        ) {
            window.location.replace("index.html");
            return true;
        }

        return false;

    } catch (error) {
        console.error("Profile check failed:", error);

        showMessage(
            "We couldn't verify your profile. Please refresh and try again.",
            "error"
        );

        return false;
    }
}


// ============================================================
// VALIDATE USERNAME
// ============================================================

function validateUsername(value) {
    const username = value.trim();

    if (!username) {
        return {
            valid: false,
            message: "Please choose a username."
        };
    }

    if (username.length < MIN_USERNAME_LENGTH) {
        return {
            valid: false,
            message: "Username must contain at least 3 characters."
        };
    }

    if (username.length > MAX_USERNAME_LENGTH) {
        return {
            valid: false,
            message: "Username cannot exceed 20 characters."
        };
    }

    if (!USERNAME_PATTERN.test(username)) {
        return {
            valid: false,
            message: "Use only letters, numbers and underscores. No spaces."
        };
    }

    return {
        valid: true,
        message: ""
    };
}


// ============================================================
// CHECK USERNAME AVAILABILITY
// ============================================================

async function checkUsernameAvailability(username, requestId) {
    const usernameLower = username.toLowerCase();

    checkingUsername = true;
    usernameAvailable = false;

    setUsernameFeedback("Checking username availability...", "checking");
    setInputStatus("Checking...", "checking");

    updateButton();

    try {
        const usernameRef = doc(db, "usernames", usernameLower);
        const usernameSnapshot = await getDoc(usernameRef);

        // Ignore outdated requests.
        if (requestId !== checkRequestId) return;

        if (usernameSnapshot.exists()) {
            const data = usernameSnapshot.data();

            // A username already assigned to this account
            // can be treated as available to that same user.
            if (currentUser && data.uid === currentUser.uid) {
                usernameAvailable = true;
                checkedUsername = usernameLower;

                setUsernameFeedback(
                    "This username belongs to your account.",
                    "success"
                );

                setInputStatus("Your username", "available");
            } else {
                usernameAvailable = false;
                checkedUsername = "";

                setUsernameFeedback(
                    "This username is already taken. Try another one.",
                    "error"
                );

                setInputStatus("Unavailable", "unavailable");
            }
        } else {
            usernameAvailable = true;
            checkedUsername = usernameLower;

            setUsernameFeedback(
                "Great! This username is available.",
                "success"
            );

            setInputStatus("Available", "available");
        }

    } catch (error) {
        console.error("Username availability error:", error);

        if (requestId !== checkRequestId) return;

        usernameAvailable = false;
        checkedUsername = "";

        setUsernameFeedback(
            "Unable to check username. Please try again.",
            "error"
        );

        setInputStatus("Check failed", "unavailable");

    } finally {
        if (requestId === checkRequestId) {
            checkingUsername = false;
            updateButton();
        }
    }
}


// ============================================================
// USERNAME INPUT LISTENER
// ============================================================

if (usernameInput) {
    usernameInput.addEventListener("input", () => {
        clearTimeout(debounceTimer);

        const username = usernameInput.value.trim();

        // Invalidate any earlier availability request.
        checkRequestId++;

        usernameAvailable = false;
        checkedUsername = "";
        checkingUsername = false;

        const validation = validateUsername(username);

        if (!validation.valid) {
            setUsernameFeedback(validation.message, "error");
            setInputStatus("Invalid", "unavailable");

            updateButton();
            return;
        }

        setUsernameFeedback("Checking availability...", "checking");
        setInputStatus("Waiting...", "checking");

        checkingUsername = true;
        updateButton();

        const requestId = checkRequestId;

        debounceTimer = setTimeout(() => {
            checkUsernameAvailability(username, requestId);
        }, 500);
    });
}


// ============================================================
// DISPLAY NAME PREVIEW
// ============================================================

if (displayNameInput) {
    displayNameInput.addEventListener("input", () => {
        const name = displayNameInput.value.trim();

        if (profileName) {
            profileName.textContent =
                name || currentUser?.displayName || "IQRANIX Member";
        }
    });
}


// ============================================================
// REGISTER USERNAME
// ============================================================

if (usernameForm) {
    usernameForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!currentUser || registrationInProgress) {
            return;
        }

        const username = usernameInput.value.trim();
        const usernameLower = username.toLowerCase();

        const validation = validateUsername(username);

        if (!validation.valid) {
            showMessage(validation.message, "error");
            return;
        }

        if (
            !usernameAvailable ||
            checkingUsername ||
            checkedUsername !== usernameLower
        ) {
            showMessage(
                "Please wait until username availability is confirmed.",
                "error"
            );
            return;
        }

        const displayName =
            displayNameInput?.value.trim().slice(
                0,
                MAX_DISPLAY_NAME_LENGTH
            ) ||
            currentUser.displayName ||
            username;

        registrationInProgress = true;
        updateButton();

        createButton.textContent = "Creating your account...";

        showMessage("Setting up your IQRANIX profile...", "info");

        try {
            const userRef = doc(db, "users", currentUser.uid);
            const usernameRef = doc(db, "usernames", usernameLower);
            const publicProfileRef = doc(db, "publicProfiles", currentUser.uid);

            await runTransaction(db, async (transaction) => {

                // All transaction reads happen before writes.
                const usernameSnapshot =
                    await transaction.get(usernameRef);

                const userSnapshot =
                    await transaction.get(userRef);

                const publicProfileSnapshot =
                    await transaction.get(publicProfileRef);

                const existingPublicProfile = publicProfileSnapshot.exists()
                    ? publicProfileSnapshot.data()
                    : {};

                const existingProfile = userSnapshot.exists()
                    ? userSnapshot.data()
                    : {};

                // Prevent another account from claiming this username.
                if (
                    usernameSnapshot.exists() &&
                    usernameSnapshot.data().uid !== currentUser.uid
                ) {
                    throw new Error("USERNAME_TAKEN");
                }

                // Do not overwrite an already completed profile.
                if (
                    typeof existingProfile.username === "string" &&
                    existingProfile.username.trim()
                ) {
                    throw new Error("PROFILE_ALREADY_COMPLETED");
                }

                // Save the unique username reservation.
                if (!usernameSnapshot.exists()) {
                    transaction.set(usernameRef, {
                        uid: currentUser.uid,
                        username: username,
                        createdAt: serverTimestamp()
                    });
                }

                // Save the user's profile.
                transaction.set(userRef, {
                    uid: currentUser.uid,
                    username: username,
                    usernameLower: usernameLower,
                    displayName: displayName,
                    email: currentUser.email || "",
                    photoURL: currentUser.photoURL || "",
                    createdAt:
                        existingProfile.createdAt || serverTimestamp(),
                    updatedAt: serverTimestamp()
                }, {
                    merge: true
                });

                // Publish only approved profile fields. The username and
                // index are committed atomically with the private user doc.
                transaction.set(publicProfileRef, {
                    uid: currentUser.uid,
                    username: username,
                    usernameLower: usernameLower,
                    name: displayName,
                    displayName: displayName,
                    avatar: currentUser.photoURL || "",
                    photoURL: currentUser.photoURL || "",
                    bio: existingPublicProfile.bio || "",
                    isPrivate: existingPublicProfile.isPrivate === true
                        || existingProfile.isPrivate === true,
                    createdAt:
                        existingPublicProfile.createdAt
                        || existingProfile.createdAt
                        || serverTimestamp(),
                    updatedAt: serverTimestamp()
                }, {
                    merge: true
                });
            });

            showMessage(
                "Your IQRANIX username has been created successfully!",
                "success"
            );

            createButton.textContent = "Welcome to IQRANIX!";

            setTimeout(() => {
                window.location.replace("index.html");
            }, 1000);

        } catch (error) {
            console.error("Username registration failed:", error);

            if (error.message === "USERNAME_TAKEN") {
                usernameAvailable = false;
                checkedUsername = "";

                setUsernameFeedback(
                    "Sorry, this username was just taken. Choose another.",
                    "error"
                );

                setInputStatus("Unavailable", "unavailable");

                showMessage(
                    "That username is no longer available.",
                    "error"
                );

            } else if (error.message === "PROFILE_ALREADY_COMPLETED") {
                window.location.replace("index.html");
                return;

            } else {
                showMessage(
                    "We couldn't create your profile. Please try again.",
                    "error"
                );
            }

            registrationInProgress = false;
            createButton.textContent = "Create My Username";

            updateButton();
        }
    });
}


// ============================================================
// AUTHENTICATION STATE
// ============================================================

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("login.html");
        return;
    }

    currentUser = user;

    updateProfilePreview(user);

    const profileCompleted = await checkExistingProfile(user);

    if (profileCompleted) return;

    updateButton();
});


// ============================================================
// INITIAL STATE
// ============================================================

if (createButton) {
    createButton.disabled = true;
}

console.log("IQRANIX username registration initialized.");
