/* ============================================================
   IQRANIX — AUTOMATIC ANDROID PAGE BUILDER
   Complete replacement

   - Discovers local JavaScript modules across HTML pages.
   - Uses Android Firebase configuration.
   - Resolves Firebase CDN imports through npm Firebase.
   - Shares common modules through esbuild splitting.
   - Preserves generated login and notification bundles.
   - Automatically injects the notification bridge into
     every generated Android HTML page.
   - Detects CSS content accidentally referenced as JavaScript.
============================================================ */

const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const WWW = path.join(ROOT, "www");
const OUTPUT = path.join(WWW, "android-bundles");

const NOTIFICATION_BUNDLE = path.join(
    WWW,
    "iqranix-notifications-bridge.bundle.js"
);

const NOTIFICATION_SCRIPT_MARKER =
    "data-iqranix-notifications";

const EXCLUDED_DIRECTORIES = new Set([
    "android-bundles",
    "node_modules"
]);

/* ============================================================
   1. FILE DISCOVERY
============================================================ */

function walk(directory) {
    const results = [];

    if (!fs.existsSync(directory)) {
        return results;
    }

    for (const item of fs.readdirSync(directory, {
        withFileTypes: true
    })) {
        const fullPath = path.join(directory, item.name);

        if (item.isDirectory()) {
            if (!EXCLUDED_DIRECTORIES.has(item.name)) {
                results.push(...walk(fullPath));
            }
        } else {
            results.push(fullPath);
        }
    }

    return results;
}

function getHtmlFiles() {
    return walk(WWW).filter(file =>
        file.toLowerCase().endsWith(".html")
    );
}

/* ============================================================
   2. MODULE SCRIPT DETECTION
============================================================ */

function getModuleScripts(html) {
    const scripts = [];

    const regex =
        /<script\b(?=[^>]*\btype\s*=\s*["']module["'])(?=[^>]*\bsrc\s*=\s*["']([^"']+)["'])[^>]*>\s*<\/script\s*>/gi;

    let match;

    while ((match = regex.exec(html)) !== null) {
        scripts.push({
            original: match[0],
            src: match[1]
        });
    }

    return scripts;
}

function isLocalJavaScript(src) {
    if (!src || /^(https?:|\/\/|data:|blob:)/i.test(src)) {
        return false;
    }

    const clean = src.split("?")[0].split("#")[0];

    return clean.toLowerCase().endsWith(".js");
}

function resolveLocalScript(htmlFile, src) {
    const clean = decodeURIComponent(
        src.split("?")[0].split("#")[0]
    );

    const absolute = clean.startsWith("/")
        ? path.join(WWW, clean.slice(1))
        : path.resolve(path.dirname(htmlFile), clean);

    const normalized = path.normalize(absolute);

    if (
        normalized !== WWW &&
        !normalized.startsWith(WWW + path.sep)
    ) {
        throw new Error(
            `Script escapes www directory: ${src}`
        );
    }

    return normalized;
}

/* ============================================================
   3. CSS DETECTION
============================================================ */

function looksLikeCss(source) {
    const content = source
        .replace(/^\uFEFF/, "")
        .trimStart();

    if (!content) {
        return false;
    }

    return (
        /^\/\*[\s\S]*?\*\/\s*(?:\.|#|:root\b|@media\b|@import\b|@font-face)/i.test(content) ||
        /^(?:\.[-\w#:[\]="' >+~*,]+|#[\w-]+|:root|body|html|\*|@media|@import|@font-face)\s*\{/i.test(content)
    );
}

/* ============================================================
   4. OUTPUT PATHS
============================================================ */

function getEntryName(sourceFile) {
    const relative = path.relative(WWW, sourceFile);

    return relative
        .replace(/\\/g, "/")
        .replace(/\.js$/i, "")
        .replace(/[^a-zA-Z0-9/_-]/g, "_");
}

function getOutputReference(sourceFile) {
    const relative = path.relative(WWW, sourceFile);

    return "./android-bundles/" +
        relative
            .replace(/\.js$/i, ".js")
            .replace(/\\/g, "/");
}

/* ============================================================
   5. ANDROID FIREBASE RESOLVER
============================================================ */

function firebasePlugin() {
    return {
        name: "iqranix-android-firebase",

        setup(build) {

            build.onResolve(
                {
                    filter: /(^|\/)firebase-config\.js$/
                },
                () => ({
                    path: path.join(
                        ROOT,
                        "firebase-config-android.js"
                    )
                })
            );

            build.onResolve(
                {
                    filter: /^https:\/\/www\.gstatic\.com\/firebasejs\/12\.17\.1\/firebase-[a-z0-9-]+\.js$/i
                },
                async args => {

                    const match = args.path.match(
                        /firebase-([a-z0-9-]+)\.js$/i
                    );

                    if (!match) {
                        return;
                    }

                    const packagePath =
                        `firebase/${match[1]}`;

                    const result = await build.resolve(
                        packagePath,
                        {
                            resolveDir: ROOT,
                            kind: "import-statement"
                        }
                    );

                    if (result.errors.length) {
                        return {
                            errors: result.errors
                        };
                    }

                    return result;
                }
            );
        }
    };
}

/* ============================================================
   6. NOTIFICATION BRIDGE INJECTION

   The notification bundle is built separately by:
   npm run build:notifications

   It must exist before this builder runs.
============================================================ */

function getNotificationScriptReference(htmlFile) {

    let relative = path.relative(
        path.dirname(htmlFile),
        NOTIFICATION_BUNDLE
    );

    relative = relative.replace(/\\/g, "/");

    if (!relative.startsWith(".")) {
        relative = "./" + relative;
    }

    return relative;
}

function injectNotificationBridge(html, htmlFile) {

    if (html.includes(NOTIFICATION_SCRIPT_MARKER)) {
        return html;
    }

    const scriptReference =
        getNotificationScriptReference(htmlFile);

    const scriptTag =
        `    <script type="module" src="${scriptReference}" ${NOTIFICATION_SCRIPT_MARKER}></script>`;

    if (/<\/body\s*>/i.test(html)) {

        return html.replace(
            /<\/body\s*>/i,
            `${scriptTag}\n</body>`
        );
    }

    return html + "\n" + scriptTag + "\n";
}

/* ============================================================
   7. NATIVE CALL ACTION ROUTER INJECTION

   Android launches the app's default page when a notification
   action is tapped. Pages other than Messages/Groups need a
   small bridge that forwards a saved Answer/Decline action to
   messages.html, where the LiveKit engine is initialized.
============================================================ */

function injectNativeCallRouter(html, htmlFile) {
    const pageName = path.basename(htmlFile).toLowerCase();

    if (pageName === "messages.html" || pageName === "group.html") {
        return html;
    }

    if (html.includes("data-iqranix-call-router")) {
        return html;
    }

    const scriptReference = path.relative(
        path.dirname(htmlFile),
        path.join(WWW, "native-call-router.js")
    ).replace(/\\/g, "/");

    const normalizedReference = scriptReference.startsWith(".")
        ? scriptReference
        : "./" + scriptReference;

    const tag = `    <script type="module" src="${normalizedReference}" data-iqranix-call-router></script>`;

    if (/<\\/body\\s*>/i.test(html)) {
        return html.replace(/<\\/body\\s*>/i, `${tag}\\n</body>`);
    }

    return html + "\\n" + tag + "\\n";
}

/* ============================================================
   8. MAIN BUILD PROCESS
============================================================ */

async function main() {

    console.log("========================================");
    console.log("IQRANIX AUTOMATIC ANDROID PAGE BUILD");
    console.log("========================================");

    if (!fs.existsSync(WWW)) {
        throw new Error(
            "www directory not found. Run prepare-web.js first."
        );
    }

    const androidConfig = path.join(
        ROOT,
        "firebase-config-android.js"
    );

    if (!fs.existsSync(androidConfig)) {
        throw new Error(
            "firebase-config-android.js not found."
        );
    }

    if (!fs.existsSync(NOTIFICATION_BUNDLE)) {
        throw new Error(
            "Notification bundle not found:\n" +
            "www/iqranix-notifications-bridge.bundle.js\n\n" +
            "Run npm run build:notifications before this builder."
        );
    }

    const htmlFiles = getHtmlFiles();

    if (!htmlFiles.length) {
        throw new Error(
            "No HTML pages found inside www."
        );
    }

    const entries = new Map();
    const pageReferences = [];
    const skippedCss = new Set();

    /* ========================================================
       8. DISCOVER PAGE MODULES
    ======================================================== */

    for (const htmlFile of htmlFiles) {

        const html = fs.readFileSync(
            htmlFile,
            "utf8"
        );

        const scripts = getModuleScripts(html);

        for (const script of scripts) {

            if (!isLocalJavaScript(script.src)) {
                continue;
            }

            const sourceFile = resolveLocalScript(
                htmlFile,
                script.src
            );

            if (!fs.existsSync(sourceFile)) {
                throw new Error(
                    `Missing JavaScript module:\n${script.src}\nReferenced by:\n${path.relative(WWW, htmlFile)}`
                );
            }

            if (/\.bundle\.js$/i.test(sourceFile)) {
                continue;
            }

            const source = fs.readFileSync(
                sourceFile,
                "utf8"
            );

            if (looksLikeCss(source)) {
                skippedCss.add(
                    path.relative(WWW, sourceFile)
                );

                continue;
            }

            if (!entries.has(sourceFile)) {
                entries.set(
                    sourceFile,
                    getEntryName(sourceFile)
                );
            }

            pageReferences.push({
                htmlFile,
                original: script.original,
                src: script.src,
                sourceFile
            });
        }
    }

    if (!entries.size) {
        throw new Error(
            "No valid JavaScript entry points were discovered."
        );
    }

    console.log(
        `Discovered ${htmlFiles.length} HTML pages.`
    );

    console.log(
        `Discovered ${entries.size} JavaScript entry points.`
    );

    /* ========================================================
       9. REPORT CSS WARNINGS
    ======================================================== */

    if (skippedCss.size) {

        console.warn("");

        console.warn(
            "WARNING: CSS content was found in JavaScript references:"
        );

        for (const file of skippedCss) {
            console.warn(`  - ${file}`);
        }

        console.warn(
            "These references were not bundled. Check their HTML script tags and correct the file extensions if necessary."
        );
    }

    /* ========================================================
       10. CLEAN PREVIOUS GENERATED BUNDLES
    ======================================================== */

    fs.rmSync(OUTPUT, {
        recursive: true,
        force: true
    });

    fs.mkdirSync(OUTPUT, {
        recursive: true
    });

    const entryPoints = {};

    for (const [sourceFile, entryName] of entries) {
        entryPoints[entryName] = sourceFile;
    }

    /* ========================================================
       11. BUNDLE PAGE MODULES
    ======================================================== */

    await esbuild.build({

        entryPoints,

        bundle: true,
        splitting: true,
        format: "esm",
        platform: "browser",
        target: ["es2022"],

        outdir: OUTPUT,

        entryNames: "[name]",
        chunkNames: "chunks/[name]-[hash]",

        minify: false,
        sourcemap: false,

        plugins: [
            firebasePlugin()
        ]
    });

    /* ========================================================
       12. UPDATE HTML SCRIPT REFERENCES
    ======================================================== */

    const htmlUpdates = new Map();

    for (const reference of pageReferences) {

        if (!htmlUpdates.has(reference.htmlFile)) {
            htmlUpdates.set(
                reference.htmlFile,
                fs.readFileSync(
                    reference.htmlFile,
                    "utf8"
                )
            );
        }

        const outputReference = getOutputReference(
            reference.sourceFile
        );

        const currentHtml = htmlUpdates.get(
            reference.htmlFile
        );

        const updatedHtml = currentHtml.replace(
            reference.original,
            reference.original.replace(
                reference.src,
                outputReference
            )
        );

        if (updatedHtml === currentHtml) {
            throw new Error(
                `Could not rewrite script reference "${reference.src}" in ${path.relative(WWW, reference.htmlFile)}`
            );
        }

        htmlUpdates.set(
            reference.htmlFile,
            updatedHtml
        );
    }

    /* ========================================================
       13. INJECT NOTIFICATION BRIDGE INTO EVERY PAGE

       This also covers HTML pages that have no local
       JavaScript module of their own.
    ======================================================== */

    let injectedPages = 0;

    for (const htmlFile of htmlFiles) {

        const currentHtml = htmlUpdates.has(htmlFile)
            ? htmlUpdates.get(htmlFile)
            : fs.readFileSync(htmlFile, "utf8");

        const withNotifications = injectNotificationBridge(
            currentHtml,
            htmlFile
        );

        const updatedHtml = injectNativeCallRouter(
            withNotifications,
            htmlFile
        );

        if (updatedHtml !== currentHtml) {
            injectedPages++;
        }

        htmlUpdates.set(
            htmlFile,
            updatedHtml
        );
    }

    /* ========================================================
       14. WRITE UPDATED HTML FILES
    ======================================================== */

    for (const [htmlFile, updatedHtml] of htmlUpdates) {

        fs.writeFileSync(
            htmlFile,
            updatedHtml,
            "utf8"
        );

        console.log(
            "Updated:",
            path.relative(WWW, htmlFile)
        );
    }

    /* ========================================================
       15. BUILD SUMMARY
    ======================================================== */

    console.log("");

    console.log("========================================");
    console.log("ANDROID PAGE BUILD COMPLETE");
    console.log(`HTML pages scanned: ${htmlFiles.length}`);
    console.log(`JavaScript entries: ${entries.size}`);
    console.log(`Notification bridge injected: ${injectedPages}`);
    console.log(`CSS references skipped: ${skippedCss.size}`);
    console.log("Shared module splitting: enabled");
    console.log("Android Firebase resolver: enabled");
    console.log("Notification bridge: enabled");
    console.log("========================================");
}

/* ============================================================
   16. ERROR HANDLING
============================================================ */

main().catch(error => {

    console.error("");

    console.error(
        "ANDROID PAGE BUILD FAILED:"
    );

    console.error(error);

    process.exit(1);
});
