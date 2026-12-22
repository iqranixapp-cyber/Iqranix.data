/* ============================================================
   IQRANIX — ANDROID CONFIGURATION
   Firebase + Google Authentication + Adhan Resources
   Native App Permissions Bridge

   Capacitor 8
   Preserves existing notification and call configuration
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

function readFile(file, label) {
    if (!fs.existsSync(file)) {
        fail(label + " was not found.");
    }

    return fs.readFileSync(file, "utf8");
}

function writeFile(file, content) {
    fs.writeFileSync(file, content, "utf8");
}

function addManifestPermission(manifest, permission) {
    const escaped = permission.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
        `<uses-permission\\b[^>]*android:name="${escaped}"`,
        "m"
    );

    if (pattern.test(manifest)) {
        return manifest;
    }

    return manifest.replace(
        /<manifest\b[^>]*>/,
        match =>
            match +
            `\n    <uses-permission android:name="${permission}" />`
    );
}

function configureNativePermissions() {
    const manifestFile = path.join(
        APP,
        "src",
        "main",
        "AndroidManifest.xml"
    );

    let manifest = readFile(
        manifestFile,
        "AndroidManifest.xml"
    );

    const permissions = [
        "android.permission.CAMERA",
        "android.permission.RECORD_AUDIO",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION"
    ];

    for (const permission of permissions) {
        manifest = addManifestPermission(manifest, permission);
    }

    writeFile(manifestFile, manifest);

    const javaRoot = path.join(
        APP,
        "src",
        "main",
        "java"
    );

    if (!fs.existsSync(javaRoot)) {
        fail("Android Java source folder was not found.");
    }

    let mainActivityFile = null;

    function findMainActivity(folder) {
        for (const entry of fs.readdirSync(folder, {
            withFileTypes: true
        })) {
            const fullPath = path.join(folder, entry.name);

            if (entry.isDirectory()) {
                const found = findMainActivity(fullPath);
                if (found) return found;
            } else if (entry.isFile() && entry.name === "MainActivity.java") {
                return fullPath;
            }
        }

        return null;
    }

    mainActivityFile = findMainActivity(javaRoot);

    if (!mainActivityFile) {
        fail(
            "MainActivity.java was not found. " +
            "The native permissions plugin cannot be registered."
        );
    }

    let mainActivity = readFile(
        mainActivityFile,
        "MainActivity.java"
    );

    const packageMatch = mainActivity.match(
        /^\s*package\s+([A-Za-z0-9_.]+)\s*;/m
    );

    if (!packageMatch) {
        fail("Could not read the Java package from MainActivity.java.");
    }

    const packageName = packageMatch[1];
    const packageDirectory = path.join(
        javaRoot,
        ...packageName.split(".")
    );

    const pluginFile = path.join(
        packageDirectory,
        "IqrPermissionsPlugin.java"
    );

    fs.mkdirSync(packageDirectory, { recursive: true });

    const pluginSource = `package ${packageName};

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.JSObject;

@CapacitorPlugin(
    name = "IqrPermissions",
    permissions = {
        @Permission(
            alias = "camera",
            strings = { Manifest.permission.CAMERA }
        ),
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class IqrPermissionsPlugin extends Plugin {

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS
            );

            intent.setData(
                Uri.fromParts(
                    "package",
                    getContext().getPackageName(),
                    null
                )
            );

            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);

        } catch (Exception error) {
            call.reject(
                "Unable to open Android App Info settings.",
                error
            );
        }
    }
}
`;

    writeFile(pluginFile, pluginSource);

    const pluginImport =
        `import ${packageName}.IqrPermissionsPlugin;`;

    if (!mainActivity.includes(pluginImport)) {
        const packageLine = /^\s*package\s+[A-Za-z0-9_.]+\s*;\s*/m;

        if (!packageLine.test(mainActivity)) {
            fail("Could not find the package declaration in MainActivity.java.");
        }

        mainActivity = mainActivity.replace(
            packageLine,
            match => match + "\n\n" + pluginImport
        );
    }

    if (!mainActivity.includes("registerPlugin(IqrPermissionsPlugin.class)")) {
        /*
         * Capacitor may generate MainActivity as an empty BridgeActivity
         * subclass. Support both that template and an existing onCreate().
         */

        if (!mainActivity.includes("import android.os.Bundle;")) {
            const importAnchor = /^package\s+[A-Za-z0-9_.]+\s*;\s*/m;
            if (!importAnchor.test(mainActivity)) {
                fail("Could not locate the package declaration in MainActivity.java.");
            }

            mainActivity = mainActivity.replace(
                importAnchor,
                match => match + "\n\nimport android.os.Bundle;"
            );
        }

        const onCreatePattern =
            /((?:public|protected)\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/;

        if (onCreatePattern.test(mainActivity)) {
            mainActivity = mainActivity.replace(
                onCreatePattern,
                match =>
                    match +
                    "\n        registerPlugin(IqrPermissionsPlugin.class);"
            );
        } else {
            const classPattern =
                /class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/;

            if (!classPattern.test(mainActivity)) {
                fail(
                    "MainActivity.java is not the expected Capacitor " +
                    "BridgeActivity class. Cannot safely add plugin registration."
                );
            }

            const classMatch = mainActivity.match(classPattern);
            const insertAt = classMatch.index + classMatch[0].length;

            mainActivity =
                mainActivity.slice(0, insertAt) +
                "\n\n    @Override\n" +
                "    public void onCreate(Bundle savedInstanceState) {\n" +
                "        registerPlugin(IqrPermissionsPlugin.class);\n" +
                "        super.onCreate(savedInstanceState);\n" +
                "    }\n" +
                mainActivity.slice(insertAt);
        }
    }

    writeFile(mainActivityFile, mainActivity);

    console.log("Native permissions manifest entries: CONFIGURED");
    console.log("Native permissions plugin: GENERATED");
    console.log("Native permissions plugin: REGISTERED");
    console.log("Android App Info action: CONFIGURED");
}

/* ============================================================
   MAIN CONFIGURATION
============================================================ */

try {
    console.log("Starting IQRANIX Android configuration...");

    if (!fs.existsSync(APP)) {
        fail("Android app folder was not generated.");
    }

    /* ========================================================
       1. FIREBASE CONFIGURATION
    ======================================================== */

    const googleJson = path.join(ROOT, "google-services.json");
    const appGoogleJson = path.join(APP, "google-services.json");

    const firebaseConfig = readFile(
        googleJson,
        "Root google-services.json"
    );

    let firebaseData;

    try {
        firebaseData = JSON.parse(firebaseConfig);
    } catch {
        fail("google-services.json contains invalid JSON.");
    }

    const expectedPackage = "com.iqranix.app";

    const firebaseClient = (firebaseData.client || []).find(
        client =>
            client.client_info?.android_client_info?.package_name ===
            expectedPackage
    );

    if (!firebaseClient) {
        fail(
            "Firebase Android package does not match " +
            expectedPackage
        );
    }

    const oauthClients = firebaseClient.oauth_client || [];

    const androidClients = oauthClients.filter(
        client => client.client_type === 1
    );

    const webClients = oauthClients.filter(
        client => client.client_type === 3
    );

    if (androidClients.length === 0) {
        fail("No Android OAuth client found in google-services.json.");
    }

    if (webClients.length === 0) {
        fail("No Web OAuth client found in google-services.json.");
    }

    const webClientId = webClients[0].client_id;

    if (
        typeof webClientId !== "string" ||
        !webClientId.endsWith(".apps.googleusercontent.com")
    ) {
        fail("The Web OAuth client ID is invalid.");
    }

    fs.copyFileSync(googleJson, appGoogleJson);

    console.log("Firebase configuration copied.");
    console.log("Firebase package: VERIFIED");
    console.log("Android OAuth clients:", androidClients.length);
    console.log("Web OAuth client: FOUND");

    /* ========================================================
       2. GOOGLE AUTHENTICATION DEPENDENCY
    ======================================================== */

    const variablesFile = path.join(
        ANDROID,
        "variables.gradle"
    );

    let variables = readFile(
        variablesFile,
        "android/variables.gradle"
    );

    const googleFlagPattern =
        /rgcfaIncludeGoogle\s*=\s*(true|false)/;

    if (googleFlagPattern.test(variables)) {
        variables = variables.replace(
            googleFlagPattern,
            "rgcfaIncludeGoogle = true"
        );
    } else {
        const extMatch = variables.match(/ext\s*\{/);

        if (!extMatch) {
            fail("Could not locate ext block in variables.gradle.");
        }

        const insertionPosition =
            extMatch.index + extMatch[0].length;

        variables =
            variables.slice(0, insertionPosition) +
            "\n    rgcfaIncludeGoogle = true\n" +
            variables.slice(insertionPosition);
    }

    writeFile(variablesFile, variables);

    if (!/rgcfaIncludeGoogle\s*=\s*true/.test(variables)) {
        fail("Failed to enable Google authentication dependency.");
    }

    console.log("Google authentication dependency: ENABLED");

    /* ========================================================
       3. GOOGLE SERVICES GRADLE DEPENDENCY
    ======================================================== */

    const rootGradleFile = path.join(
        ANDROID,
        "build.gradle"
    );

    let rootGradle = readFile(
        rootGradleFile,
        "android/build.gradle"
    );

    const googleServicesDependency =
        "com.google.gms:google-services";

    if (!rootGradle.includes(googleServicesDependency)) {
        const dependenciesMatch =
            rootGradle.match(/dependencies\s*\{/);

        if (!dependenciesMatch) {
            fail("Gradle dependencies block not found.");
        }

        rootGradle = rootGradle.replace(
            /dependencies\s*\{/,
            match =>
                match +
                "\n        classpath 'com.google.gms:google-services:4.4.4'"
        );
    }

    writeFile(rootGradleFile, rootGradle);

    /* ========================================================
       4. APPLY GOOGLE SERVICES PLUGIN
    ======================================================== */

    const appGradleFile = path.join(
        APP,
        "build.gradle"
    );

    let appGradle = readFile(
        appGradleFile,
        "android/app/build.gradle"
    );

    if (!appGradle.includes("com.google.gms.google-services")) {
        appGradle +=
            "\n\n// IQRANIX Firebase Google Services\n" +
            "apply plugin: 'com.google.gms.google-services'\n";
    }

    writeFile(appGradleFile, appGradle);

    console.log("Google Services Gradle plugin: CONFIGURED");

    /* ========================================================
       5. ADHAN RECORDINGS
    ======================================================== */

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
        APP,
        "src",
        "main",
        "res",
        "raw"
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
            "Missing Adhan recordings: " +
            missing.join(", ")
        );
    }

    /* ========================================================
       6. EXISTING ANDROID PERMISSIONS
       PRESERVE NOTIFICATION / ADHAN PERMISSIONS
    ======================================================== */

    const manifestFile = path.join(
        APP,
        "src",
        "main",
        "AndroidManifest.xml"
    );

    let manifest = readFile(
        manifestFile,
        "AndroidManifest.xml"
    );

    const existingPermissions = [
        "android.permission.FOREGROUND_SERVICE",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.RECEIVE_BOOT_COMPLETED",
        "android.permission.WAKE_LOCK",
        "android.permission.SCHEDULE_EXACT_ALARM"
    ];

    for (const permission of existingPermissions) {
        manifest = addManifestPermission(manifest, permission);
    }

    writeFile(manifestFile, manifest);

    /* ========================================================
       7. NATIVE APP PERMISSIONS BRIDGE
    ======================================================== */

    configureNativePermissions();

    /* ========================================================
       8. FINAL VALIDATION
    ======================================================== */

    console.log("------------------------------------------");
    console.log("IQRANIX ANDROID CONFIGURATION SUCCESSFUL");
    console.log("------------------------------------------");

    console.log("Package: " + expectedPackage);
    console.log("Firebase: VERIFIED");
    console.log("Android OAuth: VERIFIED");
    console.log("Web OAuth: VERIFIED");
    console.log("Google dependency: ENABLED");
    console.log("Google Services: CONFIGURED");
    console.log("Adhan recordings: 9 INSTALLED");
    console.log("Notification permissions: PRESERVED");
    console.log("Camera permission bridge: CONFIGURED");
    console.log("Microphone permission bridge: CONFIGURED");
    console.log("Notification permission bridge: CONFIGURED");
    console.log("Location permissions: CONFIGURED");
    console.log("Android App Info action: CONFIGURED");

    console.log("------------------------------------------");

} catch (error) {
    console.error("------------------------------------------");
    console.error("IQRANIX CONFIGURATION FAILED");
    console.error("------------------------------------------");

    console.error(error.message);

    process.exit(1);
}
