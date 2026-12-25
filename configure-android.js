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
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.MODIFY_AUDIO_SETTINGS"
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

    /* ========================================================
       NATIVE VOIP AUDIO ROUTING PLUGIN
       AudioManager mode/focus + speaker/earpiece selection.
       WebRTC remains responsible for microphone AEC/NS.
    ======================================================== */

    const audioPluginFile = path.join(
        packageDirectory,
        "IqrAudioPlugin.java"
    );

    const audioPluginSource = `package ${packageName};

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.AudioDeviceInfo;
import android.os.Build;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

@CapacitorPlugin(name = "IqrAudio")
public class IqrAudioPlugin extends Plugin {

    private AudioManager audioManager;
    private int previousAudioMode = AudioManager.MODE_NORMAL;
    private boolean callAudioActive = false;
    private AudioFocusRequest audioFocusRequest;

    private final AudioManager.OnAudioFocusChangeListener focusListener =
        focusChange -> {
            // WebRTC/LiveKit manages stream recovery. We intentionally do not
            // stop or mute the microphone on transient focus changes.
        };

    private AudioManager getAudioManager() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext()
                .getSystemService(Context.AUDIO_SERVICE);
        }
        return audioManager;
    }

    @PluginMethod
    public void startCallAudio(PluginCall call) {
        try {
            AudioManager manager = getAudioManager();
            if (manager == null) {
                call.reject("Android audio service is unavailable.");
                return;
            }

            if (!callAudioActive) {
                previousAudioMode = manager.getMode();
            }

            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);

            int focusResult;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();

                audioFocusRequest = new AudioFocusRequest.Builder(
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                )
                    .setAudioAttributes(attributes)
                    .setOnAudioFocusChangeListener(focusListener)
                    .setAcceptsDelayedFocusGain(false)
                    .build();

                focusResult = manager.requestAudioFocus(audioFocusRequest);
            } else {
                focusResult = manager.requestAudioFocus(
                    focusListener,
                    AudioManager.STREAM_VOICE_CALL,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
            }

            callAudioActive = true;

            JSObject result = new JSObject();
            result.put("active", true);
            result.put("mode", "MODE_IN_COMMUNICATION");
            result.put(
                "audioFocusGranted",
                focusResult == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            );
            call.resolve(result);

        } catch (Exception error) {
            call.reject("Could not prepare Android call audio.", error);
        }
    }

    @PluginMethod
    public void setSpeakerphone(PluginCall call) {
        try {
            AudioManager manager = getAudioManager();
            if (manager == null) {
                call.reject("Android audio service is unavailable.");
                return;
            }

            boolean enabled = call.getBoolean("enabled", false);
            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);

            boolean success = true;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                AudioDeviceInfo target = null;
                int wantedType = enabled
                    ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;

                List<AudioDeviceInfo> devices =
                    manager.getAvailableCommunicationDevices();

                for (AudioDeviceInfo device : devices) {
                    if (device.isSink() && device.getType() == wantedType) {
                        target = device;
                        break;
                    }
                }

                if (target != null) {
                    success = manager.setCommunicationDevice(target);
                } else if (!enabled) {
                    // Some tablets and devices have no earpiece. Clearing the
                    // explicit route lets Android select its normal route.
                    manager.clearCommunicationDevice();
                    success = true;
                } else {
                    success = false;
                }
            } else {
                manager.setSpeakerphoneOn(enabled);
            }

            JSObject result = new JSObject();
            result.put("success", success);
            result.put("route", enabled ? "speaker" : "earpiece");
            call.resolve(result);

        } catch (Exception error) {
            call.reject("Could not change Android call audio route.", error);
        }
    }

    @PluginMethod
    public void stopCallAudio(PluginCall call) {
        try {
            AudioManager manager = getAudioManager();

            if (manager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    manager.clearCommunicationDevice();
                } else {
                    manager.setSpeakerphoneOn(false);
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if (audioFocusRequest != null) {
                        manager.abandonAudioFocusRequest(audioFocusRequest);
                        audioFocusRequest = null;
                    }
                } else {
                    manager.abandonAudioFocus(focusListener);
                }

                if (callAudioActive) {
                    manager.setMode(previousAudioMode);
                }
            }

            callAudioActive = false;

            JSObject result = new JSObject();
            result.put("active", false);
            result.put("restored", true);
            call.resolve(result);

        } catch (Exception error) {
            callAudioActive = false;
            call.reject("Could not restore Android audio after the call.", error);
        }
    }
}
`;

    writeFile(audioPluginFile, audioPluginSource);

    const pluginImport =
        `import ${packageName}.IqrPermissionsPlugin;`;

    const audioPluginImport =
        `import ${packageName}.IqrAudioPlugin;`;

    function ensureJavaImport(importLine) {
        if (mainActivity.includes(importLine)) return;

        const imports = [...mainActivity.matchAll(/^import\s+[^;]+;\s*$/gm)];
        if (imports.length > 0) {
            const lastImport = imports[imports.length - 1];
            const insertAt = lastImport.index + lastImport[0].trimEnd().length;
            mainActivity =
                mainActivity.slice(0, insertAt) +
                "\n" + importLine +
                mainActivity.slice(insertAt);
            return;
        }

        const packageMatch = mainActivity.match(/^\s*package\s+[A-Za-z0-9_.]+\s*;/m);
        if (!packageMatch) {
            fail("Could not locate the Java package declaration in MainActivity.java.");
        }

        const insertAt = packageMatch.index + packageMatch[0].length;
        mainActivity =
            mainActivity.slice(0, insertAt) +
            "\n\n" + importLine +
            mainActivity.slice(insertAt);
    }

    ensureJavaImport(pluginImport);
    ensureJavaImport(audioPluginImport);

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
                match => match.trimEnd() + "\n\nimport android.os.Bundle;\n"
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

    if (!mainActivity.includes("registerPlugin(IqrAudioPlugin.class)")) {
        const permissionRegistration =
            "registerPlugin(IqrPermissionsPlugin.class);";

        if (mainActivity.includes(permissionRegistration)) {
            mainActivity = mainActivity.replace(
                permissionRegistration,
                permissionRegistration +
                "\n        registerPlugin(IqrAudioPlugin.class);"
            );
        } else {
            const onCreatePattern =
                /((?:public|protected)\s+void\s+onCreate\s*\(\s*Bundle\s+\w+\s*\)\s*\{)/;

            if (!onCreatePattern.test(mainActivity)) {
                fail("Could not register IqrAudioPlugin in MainActivity.");
            }

            mainActivity = mainActivity.replace(
                onCreatePattern,
                match => match + "\n        registerPlugin(IqrAudioPlugin.class);"
            );
        }
    }


    // IQRANIX native compass: Android rotation-vector sensor fusion + local geomagnetic declination.
    const compassPluginFile = path.join(packageDirectory, "IqrCompassPlugin.java");
    const compassPluginSource = "package ${packageName};\n\nimport android.hardware.Sensor;\nimport android.hardware.SensorEvent;\nimport android.hardware.SensorEventListener;\nimport android.hardware.SensorManager;\nimport android.view.Surface;\n\nimport com.getcapacitor.JSObject;\nimport com.getcapacitor.Plugin;\nimport com.getcapacitor.PluginCall;\nimport com.getcapacitor.PluginMethod;\nimport com.getcapacitor.annotation.CapacitorPlugin;\n\n@CapacitorPlugin(name = \"IqrCompass\")\npublic class IqrCompassPlugin extends Plugin implements SensorEventListener {\n    private SensorManager sensorManager;\n    private Sensor rotationSensor;\n    private double latitude = 0;\n    private double longitude = 0;\n    private double altitude = 0;\n    private double declination = Double.NaN;\n    private int sensorAccuracy = SensorManager.SENSOR_STATUS_UNRELIABLE;\n    private boolean active = false;\n\n    @PluginMethod\n    public void start(PluginCall call) {\n        try {\n            latitude = call.getDouble(\"latitude\", 0.0);\n            longitude = call.getDouble(\"longitude\", 0.0);\n            altitude = call.getDouble(\"altitude\", 0.0);\n            declination = call.getDouble(\"declination\", Double.NaN);\n            if (Double.isNaN(declination) || Double.isInfinite(declination)) {\n                call.reject(\"WMM2025 magnetic declination is unavailable.\");\n                return;\n            }\n            sensorManager = (SensorManager) getContext().getSystemService(android.content.Context.SENSOR_SERVICE);\n            if (sensorManager == null) {\n                call.reject(\"Android sensor service is unavailable.\");\n                return;\n            }\n            rotationSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);\n            if (rotationSensor == null) {\n                call.reject(\"This device does not provide a rotation-vector compass sensor.\");\n                return;\n            }\n            sensorManager.unregisterListener(this);\n            boolean registered = sensorManager.registerListener(this, rotationSensor, SensorManager.SENSOR_DELAY_GAME);\n            if (!registered) {\n                call.reject(\"Android could not start the compass sensor.\");\n                return;\n            }\n            active = true;\n            JSObject result = new JSObject();\n            result.put(\"active\", true);\n            result.put(\"sensor\", \"Android rotation vector\");\n            call.resolve(result);\n        } catch (Exception error) {\n            call.reject(\"Could not start the Android compass.\", error);\n        }\n    }\n\n    @PluginMethod\n    public void stop(PluginCall call) {\n        if (sensorManager != null) sensorManager.unregisterListener(this);\n        active = false;\n        JSObject result = new JSObject();\n        result.put(\"active\", false);\n        call.resolve(result);\n    }\n\n    @Override\n    public void onSensorChanged(SensorEvent event) {\n        if (!active || event.sensor.getType() != Sensor.TYPE_ROTATION_VECTOR) return;\n        try {\n            float[] rotation = new float[9];\n            float[] adjusted = new float[9];\n            float[] orientation = new float[3];\n            SensorManager.getRotationMatrixFromVector(rotation, event.values);\n\n            int rotationConstant = getActivity().getWindowManager().getDefaultDisplay().getRotation();\n            int axisX = SensorManager.AXIS_X;\n            int axisY = SensorManager.AXIS_Y;\n            if (rotationConstant == Surface.ROTATION_90) {\n                axisX = SensorManager.AXIS_Y;\n                axisY = SensorManager.AXIS_MINUS_X;\n            } else if (rotationConstant == Surface.ROTATION_180) {\n                axisX = SensorManager.AXIS_MINUS_X;\n                axisY = SensorManager.AXIS_MINUS_Y;\n            } else if (rotationConstant == Surface.ROTATION_270) {\n                axisX = SensorManager.AXIS_MINUS_Y;\n                axisY = SensorManager.AXIS_X;\n            }\n\n            SensorManager.remapCoordinateSystem(rotation, axisX, axisY, adjusted);\n            SensorManager.getOrientation(adjusted, orientation);\n\n            double magneticHeading = normalize(Math.toDegrees(orientation[0]));\n            double trueHeading = normalize(magneticHeading + declination);\n\n            JSObject payload = new JSObject();\n            payload.put(\"headingMagnetic\", magneticHeading);\n            payload.put(\"headingTrue\", trueHeading);\n            payload.put(\"declination\", declination);\n            payload.put(\"accuracy\", sensorAccuracy);\n            payload.put(\"sensor\", \"Android rotation vector + WMM2025\");\n            payload.put(\"timestamp\", System.currentTimeMillis());\n            notifyListeners(\"heading\", payload);\n        } catch (Exception ignored) {\n            // Keep the last known good heading; never publish a fabricated value.\n        }\n    }\n\n    private double normalize(double value) {\n        return ((value % 360.0) + 360.0) % 360.0;\n    }\n\n    @Override\n    public void onAccuracyChanged(Sensor sensor, int accuracy) {\n        sensorAccuracy = accuracy;\n    }\n\n    @Override\n    protected void handleOnDestroy() {\n        if (sensorManager != null) sensorManager.unregisterListener(this);\n        active = false;\n        super.handleOnDestroy();\n    }\n}".replace("${packageName}", packageName);
    writeFile(compassPluginFile, compassPluginSource);

    const compassPluginImport = `import ${packageName}.IqrCompassPlugin;`;
    ensureJavaImport(compassPluginImport);

    if (!mainActivity.includes("registerPlugin(IqrCompassPlugin.class)")) {
        const audioRegistration = "registerPlugin(IqrAudioPlugin.class);";
        if (mainActivity.includes(audioRegistration)) {
            mainActivity = mainActivity.replace(
                audioRegistration,
                audioRegistration + "\n        registerPlugin(IqrCompassPlugin.class);"
            );
        } else {
            const permissionsRegistration = "registerPlugin(IqrPermissionsPlugin.class);";
            if (mainActivity.includes(permissionsRegistration)) {
                mainActivity = mainActivity.replace(
                    permissionsRegistration,
                    permissionsRegistration + "\n        registerPlugin(IqrCompassPlugin.class);"
                );
            } else {
                fail("Could not find a safe MainActivity registration point for IqrCompassPlugin.");
            }
        }
    }

    console.log("Native compass plugin: GENERATED");
    console.log("Native compass plugin: REGISTERED");
    writeFile(mainActivityFile, mainActivity);

    if (!fs.existsSync(compassPluginFile)) {
        fail("IqrCompassPlugin.java was not generated.");
    }
    if (!mainActivity.includes("registerPlugin(IqrCompassPlugin.class)")) {
        fail("IqrCompassPlugin registration is missing from MainActivity.");
    }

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
    console.log("Android VoIP audio mode / speaker routing: CONFIGURED");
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
