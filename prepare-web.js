
/* ============================================================
   IQRANIX — ANDROID WEB PREPARATION
   COMPLETE REPLACEMENT

   Copies website files into Capacitor www/
   Prevents recursive self-copy errors.
   Preserves Android-specific login bundling.
   Adds native notifications bridge.
============================================================ */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const WWW = path.join(ROOT, "www");

console.log("Preparing IQRANIX Android website...");

/* ============================================================
   1. EXCLUDED ROOT ITEMS
============================================================ */

const EXCLUDED = new Set([
    ".git",
    ".github",
    ".idea",
    ".gradle",
    "node_modules",
    "www",
    "android",
    "ios"
]);

/* ============================================================
   2. RESET WWW DIRECTORY
============================================================ */

try {
    fs.rmSync(WWW, {
        recursive: true,
        force: true
    });

    fs.mkdirSync(WWW, {
        recursive: true
    });

} catch (error) {
    console.error(
        "Unable to prepare www directory:",
        error
    );

    process.exit(1);
}

/* ============================================================
   3. COPY ROOT ITEMS INDIVIDUALLY

   IMPORTANT:
   Never copy ROOT directly into WWW.
============================================================ */

const entries = fs.readdirSync(ROOT, {
    withFileTypes: true
});

let copied = 0;

for (const entry of entries) {
    if (EXCLUDED.has(entry.name)) {
        continue;
    }

    const source = path.join(ROOT, entry.name);
    const destination = path.join(WWW, entry.name);

    try {
        fs.cpSync(source, destination, {
            recursive: true,
            force: true
        });

        copied++;

    } catch (error) {
        console.error(
            `Failed to copy ${entry.name}:`,
            error
        );

        process.exit(1);
    }
}

console.log(
    `Copied ${copied} root items into www/.`
);

/* ============================================================
   4. ANDROID LOGIN SCRIPT

   Replace the normal browser login entry with
   the Android-compatible bundled entry.
============================================================ */

const loginHtmlPath = path.join(
    WWW,
    "login.html"
);

if (fs.existsSync(loginHtmlPath)) {
    let html = fs.readFileSync(
        loginHtmlPath,
        "utf8"
    );

    html = html.replace(
        /<script\b(?=[^>]*\bsrc=["'](?:\.\/)?login\.js["'])[^>]*>\s*<\/script>/gi,
        '<script type="module" src="login-android.bundle.js"></script>'
    );

    fs.writeFileSync(
        loginHtmlPath,
        html,
        "utf8"
    );

    console.log(
        "Android login script configured."
    );

} else {
    console.warn(
        "login.html was not found in the repository root."
    );
}

/* ============================================================
   5. NATIVE NOTIFICATIONS BRIDGE

   Load the bundled Capacitor notification bridge
   before notifications.js.
============================================================ */

const notificationsHtmlPath = path.join(
    WWW,
    "notifications.html"
);

if (fs.existsSync(notificationsHtmlPath)) {
    let html = fs.readFileSync(
        notificationsHtmlPath,
        "utf8"
    );

    const bridgeScript =
        '<script type="module" src="iqranix-notifications-bridge.bundle.js"></script>';

    if (
        !html.includes(
            "iqranix-notifications-bridge.bundle.js"
        )
    ) {
        const notificationsScript =
            /<script\b(?=[^>]*\bsrc=["'](?:\.\/)?notifications\.js["'])[^>]*>\s*<\/script>/i;

        if (notificationsScript.test(html)) {
            html = html.replace(
                notificationsScript,
                `${bridgeScript}\n$&`
            );

            console.log(
                "Native notifications bridge inserted."
            );

        } else {
            console.error(
                "Could not find notifications.js script in notifications.html."
            );

            process.exit(1);
        }
    } else {
        console.log(
            "Native notifications bridge already present."
        );
    }

    fs.writeFileSync(
        notificationsHtmlPath,
        html,
        "utf8"
    );

} else {
    console.warn(
        "notifications.html was not found."
    );
}

/* ============================================================
   6. VERIFY OUTPUT
============================================================ */

if (!fs.existsSync(WWW)) {
    console.error(
        "Android www directory was not created."
    );

    process.exit(1);
}

console.log("");
console.log("IQRANIX Android website prepared successfully.");
console.log("Output:", WWW);
console.log("Ready for Capacitor build.");
