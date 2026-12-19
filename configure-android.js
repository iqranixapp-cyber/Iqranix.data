
/* ============================================================
   IQRANIX — ANDROID CONFIGURATION
   Firebase + Google Authentication + Native Adhan Resources

   Responsibilities:
   1. Configure Firebase Google Services.
   2. Enable Google authentication.
   3. Install all nine Adhan MP3 recordings.
   4. Prepare Android permissions for native playback.
   5. Preserve existing Android configuration.
============================================================ */

"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ANDROID = path.join(ROOT, "android");
const APP = path.join(ANDROID, "app");

function fail(message) {
    throw new Error(message);
}

function ensureDirectory(directory) {
    fs.mkdirSync(directory, { recursive: true });
}

function addManifestPermissions(manifest) {

    const permissions = [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.RECEIVE_BOOT_COMPLETED",
        "android.permission.WAKE_LOCK",
        "android.permission.SCHEDULE_EXACT_ALARM"
    ];

    for (const permission of permissions) {

        const escaped = permission.replace(/\./g, "\\.");

        const expression = new RegExp(
            `<uses-permission\\s+android:name="${escaped}"\\s*/>`
        );

        if (!expression.test(manifest)) {

            manifest = manifest.replace(
                /<manifest\b[^>]*>/,
                match =>
                    match +
                    `\n    <uses-permission android:name="${permission}" />`
            );

        }
    }

    return manifest;
}

try {

    console.log("Starting IQRANIX Android configuration...");

    /* ========================================================
       1. VERIFY ANDROID PROJECT
    ======================================================== */

    if (!fs.existsSync(APP)) {
        fail("Android app folder was not generated.");
    }

    const manifestFile = path.join(
        APP,
        "src",
        "main",
        "AndroidManifest.xml"
    );

    if (!fs.existsSync(manifestFile)) {
        fail("AndroidManifest.xml was not found.");
    }

    /* ========================================================
       2. FIREBASE GOOGLE SERVICES
    ======================================================== */

    const googleJson = path.join(
        ROOT,
        "google-services.json"
    );

    if (!fs.existsSync(googleJson)) {
        fail("google-services.json is missing from repository root.");
    }

    fs.copyFileSync(
        googleJson,
        path.join(APP, "google-services.json")
    );

    /* ========================================================
       3. ENABLE GOOGLE AUTHENTICATION
    ======================================================== */

    const variablesFile = path.join(
        ANDROID,
        "variables.gradle"
    );

    if (!fs.existsSync(variablesFile)) {
        fail("android/variables.gradle was not found.");
    }

    let variables = fs.readFileSync(
        variablesFile,
        "utf8"
    );

    if (!variables.includes("rgcfaIncludeGoogle")) {

        const extMatch = variables.match(/ext\s*\{/);

        if (!extMatch) {
            fail("Could not locate ext block in variables.gradle.");
        }

        const insertAt =
            extMatch.index + extMatch[0].length;

        variables =
            variables.slice(0, insertAt) +
            "\n    rgcfaIncludeGoogle = true\n" +
            variables.slice(insertAt);

    }

    fs.writeFileSync(
        variablesFile,
        variables,
        "utf8"
    );

    /* ========================================================
       4. GOOGLE SERVICES GRADLE PLUGIN
    ======================================================== */

    const rootGradleFile = path.join(
        ANDROID,
        "build.gradle"
    );

    if (!fs.existsSync(rootGradleFile)) {
        fail("android/build.gradle was not found.");
    }

    let rootGradle = fs.readFileSync(
        rootGradleFile,
        "utf8"
    );

    if (
        !rootGradle.includes(
            "com.google.gms:google-services"
        )
    ) {

        const dependencyBlock =
            /dependencies\s*\{/;

        if (!dependencyBlock.test(rootGradle)) {
            fail("Could not locate Gradle dependencies block.");
        }

        rootGradle = rootGradle.replace(
            dependencyBlock,
            match =>
                match +
                "\n        classpath 'com.google.gms:google-services:4.4.4'"
        );

    }

    fs.writeFileSync(
        rootGradleFile,
        rootGradle,
        "utf8"
    );

    /* ========================================================
       5. APPLY GOOGLE SERVICES TO APP
    ======================================================== */

    const appGradleFile = path.join(
        APP,
        "build.gradle"
    );

    if (!fs.existsSync(appGradleFile)) {
        fail("android/app/build.gradle was not found.");
    }

    let appGradle = fs.readFileSync(
        appGradleFile,
        "utf8"
    );

    if (
        !appGradle.includes(
            "com.google.gms.google-services"
        )
    ) {

        appGradle +=
            "\n\n// IQRANIX Firebase Google Services\n" +
            "apply plugin: 'com.google.gms.google-services'\n";

    }

    fs.writeFileSync(
        appGradleFile,
        appGradle,
        "utf8"
    );

    /* ========================================================
       6. INSTALL ADHAN AUDIO RESOURCES
    ======================================================== */

    const adhanFiles = [
        "istanbul.mp3",
        "abdulbasit.mp3",
        "aqsa.mp3",
        "dubai.mp3",
        "egypt.mp3",
        "fajr.mp3",
        "madinah.mp3",
        "makkah.mp3",
        "pakistan.mp3"
    ];

    const rawFolder = path.join(
        APP,
        "src",
        "main",
        "res",
        "raw"
    );

    ensureDirectory(rawFolder);

    for (const filename of adhanFiles) {

        const source = path.join(
            ROOT,
            filename
        );

        if (!fs.existsSync(source)) {
            fail(`Missing Adhan recording: ${filename}`);
        }

        const destination = path.join(
            rawFolder,
            filename
        );

        fs.copyFileSync(
            source,
            destination
        );

        console.log(
            `Installed Adhan: ${filename}`
        );

    }

    /* ========================================================
       7. ANDROID PLAYBACK PERMISSIONS
    ======================================================== */

    let manifest = fs.readFileSync(
        manifestFile,
        "utf8"
    );

    if (!manifest.includes("<manifest")) {
        fail("Invalid Android manifest.");
    }

    manifest = addManifestPermissions(manifest);

    fs.writeFileSync(
        manifestFile,
        manifest,
        "utf8"
    );

    /* ========================================================
       8. COMPLETE
    ======================================================== */

    console.log("");
    console.log("==========================================");
    console.log(" IQRANIX ANDROID CONFIGURATION COMPLETED");
    console.log("==========================================");
    console.log("Firebase configuration: READY");
    console.log("Google authentication: ENABLED");
    console.log("Adhan audio resources: 9 INSTALLED");
    console.log("Android playback permissions: PREPARED");
    console.log("==========================================");

} catch (error) {

    console.error("");
    console.error("IQRANIX Android configuration failed:");
    console.error(error.message);

    process.exit(1);

}
