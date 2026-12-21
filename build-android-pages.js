
/* ============================================================
   IQRANIX — AUTOMATIC ANDROID PAGE BUILDER

   Automatically discovers JavaScript modules referenced
   by every HTML page inside www/.

   - No manually maintained page list.
   - Shared Firebase module instances.
   - Android Firebase configuration.
   - Original website files remain unchanged.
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
        relative.replace(/\.js$/i, ".js")
            .replace(/\\/g, "/");
}

function firebasePlugin() {
    return {
        name: "iqranix-android-firebase",

        setup(build) {

            /*
             * All page imports of the original website
             * Firebase config use the Android config.
             */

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

            /*
             * Convert Firebase CDN module imports into
             * installed npm Firebase module imports.
             */

            build.onResolve(
                {
                    filter: /^https:\/\/www\.gstatic\.com\/firebasejs\/12\.17\.1\/firebase-[a-z0-9-]+\.js$/i
                },
                args => {
                    const match = args.path.match(
                        /firebase-([a-z0-9-]+)\.js$/i
                    );

                    if (!match) return;

                    return {
                        path: `firebase/${match[1]}`
                    };
                }
            );
        }
    };
}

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

    /*
     * Discover every local JavaScript module referenced
     * by every HTML page.
     */

    for (const htmlFile of htmlFiles) {
        const html = fs.readFileSync(htmlFile, "utf8");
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
            "No local JavaScript module entry points were discovered."
        );
    }

    console.log(
        `Discovered ${htmlFiles.length} HTML pages.`
    );

    console.log(
        `Discovered ${entries.size} JavaScript entry points.`
    );

    /*
     * Rebuild generated Android bundles.
     */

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

    /*
     * Update each Android HTML page to reference its
     * corresponding generated JavaScript bundle.
     */

    const htmlUpdates = new Map();

    for (const reference of pageReferences) {
        if (!htmlUpdates.has(reference.htmlFile)) {
            htmlUpdates.set(
                reference.htmlFile,
                fs.readFileSync(reference.htmlFile, "utf8")
            );
        }

        const outputReference = getOutputReference(
            reference.sourceFile
        );

        const html = htmlUpdates.get(reference.htmlFile);

        htmlUpdates.set(
            reference.htmlFile,
            html.replace(
                reference.original,
                reference.original.replace(
                    reference.src,
                    outputReference
                )
            )
        );
    }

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

    console.log("========================================");
    console.log("ANDROID BUILD DISCOVERY COMPLETE");
    console.log(`HTML pages: ${htmlFiles.length}`);
    console.log(`JavaScript modules: ${entries.size}`);
    console.log("Shared module splitting: enabled");
    console.log("========================================");
}

main().catch(error => {
    console.error("ANDROID PAGE BUILD FAILED");
    console.error(error);
    process.exit(1);
});
