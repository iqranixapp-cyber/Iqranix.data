
/* ============================================================
   IQRANIX — AUTOMATIC ANDROID PAGE BUILDER
   Complete replacement

   - Discovers local JavaScript modules across HTML pages.
   - Uses Android Firebase configuration.
   - Resolves Firebase CDN imports through npm Firebase.
   - Shares common modules through esbuild splitting.
   - Preserves generated login and notification bundles.
   - Detects CSS content accidentally referenced as JavaScript.
============================================================ */

const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const WWW = path.join(ROOT, "www");
const OUTPUT = path.join(WWW, "android-bundles");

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

   Prevent CSS files accidentally referenced as JavaScript
   from being passed to esbuild.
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

   Redirects website Firebase configuration imports to the
   Android configuration.

   Firebase CDN imports are redirected to npm Firebase.

   IMPORTANT:
   esbuild requires "import-statement" as the resolver kind.
============================================================ */

function firebasePlugin() {
    return {
        name: "iqranix-android-firebase",

        setup(build) {

            /* Redirect firebase-config.js */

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

            /* Redirect Firebase CDN modules */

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
   6. MAIN BUILD PROCESS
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
       7. DISCOVER PAGE MODULES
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

            /* Do not bundle existing generated bundles again. */

            if (/\.bundle\.js$/i.test(sourceFile)) {
                continue;
            }

            const source = fs.readFileSync(
                sourceFile,
                "utf8"
            );

            /* Skip CSS mistakenly referenced as JavaScript. */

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
       8. REPORT CSS WARNINGS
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
       9. CLEAN PREVIOUS GENERATED BUNDLES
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
       10. BUNDLE PAGE MODULES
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
       11. UPDATE HTML SCRIPT REFERENCES

       Only the Android www copies are modified.
       Original website files remain unchanged.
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
       12. WRITE UPDATED HTML FILES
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
       13. BUILD SUMMARY
    ======================================================== */

    console.log("");

    console.log("========================================");
    console.log("ANDROID PAGE BUILD COMPLETE");
    console.log(`HTML pages scanned: ${htmlFiles.length}`);
    console.log(`JavaScript entries: ${entries.size}`);
    console.log(`CSS references skipped: ${skippedCss.size}`);
    console.log("Shared module splitting: enabled");
    console.log("Android Firebase resolver: enabled");
    console.log("========================================");
}

/* ============================================================
   14. ERROR HANDLING
============================================================ */

main().catch(error => {

    console.error("");

    console.error(
        "ANDROID PAGE BUILD FAILED:"
    );

    console.error(error);

    process.exit(1);
});
