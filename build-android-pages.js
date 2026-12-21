
/* ============================================================
   IQRANIX — ANDROID PAGE AUTHENTICATION BUILD

   Purpose:
   - Use firebase-config-android.js in Android page bundles.
   - Keep the original website firebase-config.js unchanged.
   - Bundle Home, Community, Community Navigation and Account.
   - Share Firebase modules between page entry points.
============================================================ */

const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const WWW = path.join(ROOT, "www");
const OUTPUT = path.join(WWW, "android-bundles");

const ENTRY_POINTS = {
    "home.android": "home.js",
    "community.android": "community.js",
    "community-nav.android": "community-nav.js",
    "account.android": "account.js"
};

const HTML_PAGES = {
    "index.html": {
        "home.js": "android-bundles/home.android.js"
    },

    "community.html": {
        "community.js": "android-bundles/community.android.js",
        "community-nav.js": "android-bundles/community-nav.android.js"
    },

    "account.html": {
        "account.js": "android-bundles/account.android.js",
        "community-nav.js": "android-bundles/community-nav.android.js"
    }
};

function replaceScriptReference(html, original, replacement) {
    const normalReference = `src="${original}"`;
    const relativeReference = `src="./${original}"`;

    html = html.split(normalReference)
        .join(`src="./${replacement}"`);

    html = html.split(relativeReference)
        .join(`src="./${replacement}"`);

    return html;
}

async function main() {
    console.log("========================================");
    console.log("IQRANIX ANDROID PAGE BUILD");
    console.log("========================================");

    if (!fs.existsSync(WWW)) {
        throw new Error(
            "www directory does not exist. Run prepare-web.js first."
        );
    }

    if (!fs.existsSync(
        path.join(ROOT, "firebase-config-android.js")
    )) {
        throw new Error(
            "firebase-config-android.js was not found."
        );
    }

    for (const [entryName, sourceFile] of Object.entries(ENTRY_POINTS)) {
        const sourcePath = path.join(ROOT, sourceFile);

        if (!fs.existsSync(sourcePath)) {
            throw new Error(
                `Required source file missing: ${sourceFile}`
            );
        }
    }

    fs.rmSync(OUTPUT, {
        recursive: true,
        force: true
    });

    fs.mkdirSync(OUTPUT, {
        recursive: true
    });

    await esbuild.build({
        entryPoints: Object.fromEntries(
            Object.entries(ENTRY_POINTS).map(([name, file]) => [
                name,
                path.join(ROOT, file)
            ])
        ),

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
            {
                name: "iqranix-android-firebase",

                setup(build) {

                    /*
                     * Redirect page imports of the website
                     * Firebase configuration to the Android
                     * configuration.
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
                     * Replace Firebase CDN imports with the
                     * installed Firebase npm package.
                     */

                    build.onResolve(
                        {
                            filter: /^https:\/\/www\.gstatic\.com\/firebasejs\/12\.17\.1\/firebase-(app|auth|firestore|storage)\.js$/
                        },
                        args => {
                            const match = args.path.match(
                                /firebase-(app|auth|firestore|storage)\.js$/
                            );

                            if (!match) {
                                return;
                            }

                            return {
                                path: `firebase/${match[1]}`
                            };
                        }
                    );
                }
            }
        ]
    });

    console.log("Android page bundles created.");

    /*
     * Rewrite only the Android copies inside www/.
     * Original website HTML files remain unchanged.
     */

    for (const [htmlFile, replacements] of Object.entries(HTML_PAGES)) {
        const htmlPath = path.join(WWW, htmlFile);

        if (!fs.existsSync(htmlPath)) {
            throw new Error(
                `Required Android HTML file missing: ${htmlFile}`
            );
        }

        let html = fs.readFileSync(htmlPath, "utf8");

        for (const [original, replacement] of Object.entries(replacements)) {
            const before = html;

            html = replaceScriptReference(
                html,
                original,
                replacement
            );

            if (html === before) {
                throw new Error(
                    `Could not find script reference "${original}" in ${htmlFile}.`
                );
            }
        }

        fs.writeFileSync(htmlPath, html, "utf8");

        console.log(`Updated Android scripts: ${htmlFile}`);
    }

    console.log("========================================");
    console.log("ANDROID PAGE BUILD COMPLETE");
    console.log("========================================");
}

main().catch(error => {
    console.error("ANDROID PAGE BUILD FAILED:");
    console.error(error);
    process.exit(1);
});
