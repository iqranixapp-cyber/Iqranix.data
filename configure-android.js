
/* ============================================================
   IQRANIX — ANDROID GOOGLE SERVICES CONFIGURATION
   Runs after Capacitor creates the Android project.
============================================================ */

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ANDROID = path.join(ROOT, "android");

function fail(message) {
    throw new Error(message);
}

try {
    const googleJson = path.join(ROOT, "google-services.json");
    const appFolder = path.join(ANDROID, "app");
    const variablesFile = path.join(ANDROID, "variables.gradle");
    const rootGradleFile = path.join(ANDROID, "build.gradle");
    const appGradleFile = path.join(appFolder, "build.gradle");

    if (!fs.existsSync(googleJson)) {
        fail("google-services.json is missing from the repository root.");
    }

    if (!fs.existsSync(appFolder)) {
        fail("Android app folder was not generated.");
    }

    // Copy Firebase configuration into the Android app.
    fs.copyFileSync(
        googleJson,
        path.join(appFolder, "google-services.json")
    );

    // Enable the Google authentication dependency.
    if (!fs.existsSync(variablesFile)) {
        fail("android/variables.gradle was not found.");
    }

    let variables = fs.readFileSync(variablesFile, "utf8");

    if (!variables.includes("rgcfaIncludeGoogle")) {
        const extMatch = variables.match(/ext\s*\{/);

        if (!extMatch) {
            fail("Could not locate the ext block in variables.gradle.");
        }

        const insertAt = extMatch.index + extMatch[0].length;

        variables =
            variables.slice(0, insertAt) +
            "\n    rgcfaIncludeGoogle = true" +
            variables.slice(insertAt);
    }

    fs.writeFileSync(variablesFile, variables, "utf8");

    // Register the Google Services Gradle plugin.
    if (!fs.existsSync(rootGradleFile)) {
        fail("android/build.gradle was not found.");
    }

    let rootGradle = fs.readFileSync(rootGradleFile, "utf8");

    if (!rootGradle.includes("com.google.gms:google-services")) {
        const dependencyBlock = /dependencies\s*\{/;

        if (!dependencyBlock.test(rootGradle)) {
            fail("Could not locate the dependencies block in android/build.gradle.");
        }

        rootGradle = rootGradle.replace(
            dependencyBlock,
            match =>
                match +
                "\n        classpath 'com.google.gms:google-services:4.4.4'"
        );
    }

    fs.writeFileSync(rootGradleFile, rootGradle, "utf8");

    // Apply Google Services to the Android app module.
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

    console.log("IQRANIX Android Google configuration completed.");
    console.log("Firebase configuration copied.");
    console.log("Google authentication dependency enabled.");

} catch (error) {
    console.error("Android configuration failed:", error.message);
    process.exit(1);
}
