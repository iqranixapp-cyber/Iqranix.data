
/* ============================================================
   IQRANIX — ANDROID WEB PREPARATION
   Preserves website login.
   Switches only the Android copy to native login.
============================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const OUTPUT = path.join(ROOT, "www");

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

function copyWebsite(source, destination) {
    fs.mkdirSync(destination, { recursive: true });

    for (const item of fs.readdirSync(source, {
        withFileTypes: true
    })) {
        if (EXCLUDED.has(item.name)) continue;

        const sourcePath = path.join(source, item.name);
        const destinationPath = path.join(destination, item.name);

        if (item.isDirectory()) {
            copyWebsite(sourcePath, destinationPath);
        } else if (item.isFile()) {
            fs.copyFileSync(sourcePath, destinationPath);
        }
    }
}

try {
    const sourceLogin = path.join(ROOT, "login.html");

    if (!fs.existsSync(path.join(ROOT, "index.html"))) {
        throw new Error("index.html was not found in the repository root.");
    }

    if (!fs.existsSync(sourceLogin)) {
        throw new Error("login.html was not found in the repository root.");
    }

    fs.rmSync(OUTPUT, {
        recursive: true,
        force: true
    });

    copyWebsite(ROOT, OUTPUT);

    // Change only the Android build's login page.
    const androidLogin = path.join(OUTPUT, "login.html");

    let html = fs.readFileSync(androidLogin, "utf8");

    const originalScript =
        '<script type="module" src="login.js"></script>';

    const androidScript =
        '<script type="module" src="login-android.bundle.js"></script>';

    if (!html.includes(originalScript)) {
        throw new Error(
            "Could not find the expected login.js script in login.html. No login script was changed."
        );
    }

    html = html.replace(originalScript, androidScript);

    fs.writeFileSync(androidLogin, html, "utf8");

    console.log("IQRANIX website successfully prepared.");
    console.log("Android login configured separately.");
    console.log("Web assets location:", OUTPUT);

} catch (error) {
    console.error("IQRANIX preparation failed:", error.message);
    process.exit(1);
}
