
/* ============================================================
   IQRANIX — ANDROID CONFIGURATION
   Firebase + Google Authentication + Adhan Resources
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

try {
    console.log("Starting IQRANIX Android configuration...");

    const googleJson = path.join(ROOT, "google-services.json");
    const variablesFile = path.join(ANDROID, "variables.gradle");
    const rootGradleFile = path.join(ANDROID, "build.gradle");
    const appGradleFile = path.join(APP, "build.gradle");
    const manifestFile = path.join(
        APP, "src", "main", "AndroidManifest.xml"
    );

    if (!fs.existsSync(APP)) {
        fail("Android app folder was not generated.");
    }

    /* FIREBASE */

    if (!fs.existsSync(googleJson)) {
        fail("google-services.json is missing from repository root.");
    }

    fs.copyFileSync(
        googleJson,
        path.join(APP, "google-services.json")
    );

    /* GOOGLE AUTHENTICATION */

    if (!fs.existsSync(variablesFile)) {
        fail("android/variables.gradle was not found.");
    }

    let variables = fs.readFileSync(variablesFile, "utf8");

    if (!variables.includes("rgcfaIncludeGoogle")) {
        const match = variables.match(/ext\s*\{/);

        if (!match) {
            fail("Could not locate ext block in variables.gradle.");
        }

        const position = match.index + match[0].length;

        variables =
            variables.slice(0, position) +
            "\n    rgcfaIncludeGoogle = true\n" +
            variables.slice(position);
    }

    fs.writeFileSync(variablesFile, variables, "utf8");

    /* GOOGLE SERVICES GRADLE */

    if (!fs.existsSync(rootGradleFile)) {
        fail("android/build.gradle was not found.");
    }

    let rootGradle = fs.readFileSync(rootGradleFile, "utf8");

    if (!rootGradle.includes("com.google.gms:google-services")) {
        if (!/dependencies\s*\{/.test(rootGradle)) {
            fail("Gradle dependencies block not found.");
        }

        rootGradle = rootGradle.replace(
            /dependencies\s*\{/,
            match =>
                match +
                "\n        classpath 'com.google.gms:google-services:4.4.4'"
        );
    }

    fs.writeFileSync(rootGradleFile, rootGradle, "utf8");

    /* APPLY GOOGLE SERVICES */

    if (!fs.existsSync(appGradleFile)) {
        fail("android/app/build.gradle was not found.");
    }

    let appGradle = fs.readFileSync(appGradleFile, "utf8");

    if (!appGradle.includes("com.google.gms.google-services")) {
        appGradle +=
            "\n\n// IQRANIX Firebase Google Services\n" +
            "apply plugin: 'com.google.gms.google-services'\n";
    }

    fs.writeFileSync(appGradleFile, appGradle, "utf8");

    /* ADHAN RECORDINGS */

    const recordings = [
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

    const possibleFolders = [
        ROOT,
        path.join(ROOT, "resources", "adhan")
    ];

    const rawFolder = path.join(
        APP, "src", "main", "res", "raw"
    );

    fs.mkdirSync(rawFolder, { recursive: true });

    const missing = [];

    for (const filename of recordings) {
        let source = null;

        for (const folder of possibleFolders) {
            const candidate = path.join(folder, filename);

            if (fs.existsSync(candidate)) {
                source = candidate;
                break;
            }
        }

        if (!source) {
            missing.push(filename);
            console.error("NOT FOUND:", filename);
            continue;
        }

        fs.copyFileSync(
            source,
            path.join(rawFolder, filename)
        );

        console.log("INSTALLED:", filename);
    }

    if (missing.length > 0) {
        fail(
            "Missing recordings: " + missing.join(", ") +
            ". Upload these MP3 files to the repository."
        );
    }

    /* ANDROID PERMISSIONS */

    if (!fs.existsSync(manifestFile)) {
        fail("AndroidManifest.xml was not found.");
    }

    let manifest = fs.readFileSync(manifestFile, "utf8");

    const permissions = [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.RECEIVE_BOOT_COMPLETED",
        "android.permission.WAKE_LOCK",
        "android.permission.SCHEDULE_EXACT_ALARM"
    ];

    for (const permission of permissions) {
        if (!manifest.includes(`android:name="${permission}"`)) {
            manifest = manifest.replace(
                /<manifest\b[^>]*>/,
                match =>
                    match +
                    `\n    <uses-permission android:name="${permission}" />`
            );
        }
    }

    fs.writeFileSync(manifestFile, manifest, "utf8");

    console.log("--------------------------------");
    console.log("IQRANIX CONFIGURATION SUCCESSFUL");
    console.log("Firebase: configured");
    console.log("Google authentication: enabled");
    console.log("Adhan recordings: 9 installed");
    console.log("--------------------------------");

} catch (error) {
    console.error("IQRANIX CONFIGURATION FAILED:");
    console.error(error.message);
    process.exit(1);
}
