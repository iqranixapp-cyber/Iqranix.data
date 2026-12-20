
/*========================================================
  IQRANIX — ANDROID WEB PREPARATION

  Responsibilities:
  1. Copy website files into www/
  2. Exclude development and Android build folders
  3. Switch Android login to login-android.bundle.js
  4. Load native notifications bridge before notifications.js
========================================================*/

"use strict";

const fs = require("fs");
const path = require("path");


/*========================================================
  1. PATHS
========================================================*/

const ROOT = __dirname;

const WWW = path.join(
    ROOT,
    "www"
);


/*========================================================
  2. EXCLUDED DIRECTORIES
========================================================*/

const EXCLUDED = new Set([

    ".git",
    ".github",
    "node_modules",
    "www",
    "android",
    "ios",
    ".idea",
    ".gradle"

]);


/*========================================================
  3. VERIFY WEBSITE ENTRY
========================================================*/

const indexFile = path.join(
    ROOT,
    "index.html"
);

if (!fs.existsSync(indexFile)) {

    throw new Error(
        "IQRANIX build failed: root index.html was not found."
    );

}


/*========================================================
  4. PREPARE WWW DIRECTORY
========================================================*/

console.log(
    "Preparing IQRANIX Android website..."
);

if (fs.existsSync(WWW)) {

    fs.rmSync(
        WWW,
        {
            recursive: true,
            force: true
        }
    );

}

fs.mkdirSync(
    WWW,
    {
        recursive: true
    }
);


/*========================================================
  5. COPY WEBSITE FILES
========================================================*/

fs.cpSync(
    ROOT,
    WWW,
    {
        recursive: true,

        filter: (source) => {

            const relative =
                path.relative(ROOT, source);

            if (!relative) return true;

            const firstPart =
                relative.split(path.sep)[0];

            return !EXCLUDED.has(firstPart);

        }
    }
);

console.log(
    "Website files copied into www/."
);


/*========================================================
  6. ANDROID LOGIN SCRIPT
========================================================*/

const loginFile = path.join(
    WWW,
    "login.html"
);

if (fs.existsSync(loginFile)) {

    let html =
        fs.readFileSync(
            loginFile,
            "utf8"
        );

    html = html.replace(
        /(<script\b[^>]*type=["']module["'][^>]*src=["'])login\.js(["'][^>]*><\/script>)/i,
        "$1login-android.bundle.js$2"
    );

    fs.writeFileSync(
        loginFile,
        html,
        "utf8"
    );

    console.log(
        "Android login bundle configured."
    );

} else {

    console.warn(
        "login.html was not found in www/."
    );

}


/*========================================================
  7. ANDROID NOTIFICATIONS BRIDGE
========================================================*/

const notificationsFile = path.join(
    WWW,
    "notifications.html"
);

if (fs.existsSync(notificationsFile)) {

    let html =
        fs.readFileSync(
            notificationsFile,
            "utf8"
        );

    const bridgeScript =
        '<script type="module" src="iqranix-notifications-bridge.bundle.js"></script>';

    const notificationsScriptPattern =
        /<script\b(?=[^>]*\btype=["']module["'])(?=[^>]*\bsrc=["']notifications\.js["'])[^>]*><\/script>/i;

    if (!html.includes("iqranix-notifications-bridge.bundle.js")) {

        if (
            notificationsScriptPattern.test(html)
        ) {

            html = html.replace(
                notificationsScriptPattern,
                `${bridgeScript}\n    $&`
            );

        } else {

            console.warn(
                "notifications.js module script was not found. Bridge was not inserted."
            );

        }

    }

    fs.writeFileSync(
        notificationsFile,
        html,
        "utf8"
    );

    console.log(
        "Android notifications bridge configured."
    );

} else {

    console.warn(
        "notifications.html was not found in www/."
    );

}


/*========================================================
  8. BUILD SUMMARY
========================================================*/

console.log("--------------------------------------");

console.log(
    "IQRANIX Android web preparation complete."
);

console.log(
    "Output directory: www/"
);

console.log("--------------------------------------");
