"use strict";

const KAABA = { lat: 21.422487, lon: 39.826206 };
const EARTH_RADIUS_KM = 6371.0088;
let latitude = null, longitude = null, altitude = 0, gpsAccuracy = null;
let qiblaBearing = null, headingTrue = null, headingMagnetic = null, declination = null, headingReferenceKnown = false;
let compassStarted = false, compassStarting = false, nativeCompass = false, locationWatchId = null;
let sensorReliable = false;
let lastHeading = null, smoothHeading = null, orientationSeen = false;
let compassSoundEnabled = false, compassAudioContext = null, lastSoundHeading = null, lastSoundAt = 0;

const $ = id => document.getElementById(id);
const normalize = angle => ((angle % 360) + 360) % 360;
const angleDiff = (a, b) => ((a - b + 540) % 360) - 180;
const rad = value => value * Math.PI / 180;

function calculateQiblaBearing(lat, lon) {
    if (![lat, lon].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const phi1 = rad(lat), phi2 = rad(KAABA.lat), deltaLambda = rad(KAABA.lon - lon);
    const y = Math.sin(deltaLambda) * Math.cos(phi2);
    const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
    return normalize(Math.atan2(y, x) * 180 / Math.PI);
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const dPhi = rad(lat2 - lat1), dLambda = rad(lon2 - lon1);
    const a = Math.sin(dPhi / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLambda / 2) ** 2;
    return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function circularSmooth(value) {
    if (smoothHeading === null) return smoothHeading = value;
    const delta = angleDiff(value, smoothHeading);
    if (Math.abs(delta) > 100) return smoothHeading = value;
    smoothHeading = normalize(smoothHeading + delta * 0.22);
    return smoothHeading;
}

function setStatus(type, title, message) {
    const dot = $("statusDot");
    if (dot) { dot.classList.remove("good", "warning"); dot.classList.add(type === "good" ? "good" : "warning"); }
    if ($("statusTitle")) $("statusTitle").textContent = title;
    if ($("statusMessage")) $("statusMessage").textContent = message;
    if ($("alignmentText")) $("alignmentText").textContent = type === "good" ? "Aligned" : "Qibla";
}

function updateLocation(position) {
    const c = position.coords;
    latitude = Number(c.latitude); longitude = Number(c.longitude);
    altitude = Number.isFinite(c.altitude) ? c.altitude : 0;
    gpsAccuracy = Number(c.accuracy);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    qiblaBearing = calculateQiblaBearing(latitude, longitude);
    const distance = calculateDistance(latitude, longitude, KAABA.lat, KAABA.lon);
    $("locationTitle").textContent = "Location detected";
    $("locationDetails").textContent = Number.isFinite(gpsAccuracy) ? "GPS accuracy ±" + Math.round(gpsAccuracy) + " m" : "Coordinates received";
    $("coordinates").textContent = latitude.toFixed(5) + ", " + longitude.toFixed(5);
    $("gpsAccuracy").textContent = "GPS accuracy ±" + (Number.isFinite(gpsAccuracy) ? Math.round(gpsAccuracy) + " m" : "unknown");
    $("distance").textContent = distance < 1 ? Math.round(distance * 1000) + " m" : distance.toFixed(1) + " km";
    $("bearingValue").textContent = qiblaBearing.toFixed(1) + "°";
    $("bearingDirection").textContent = direction(qiblaBearing) + " from true north";
    if (!compassStarted) setStatus("warning", "Qibla calculated", "Enable the compass for live turn-by-turn alignment.");
    startNativeCompassIfAvailable();
}

function direction(degrees) {
    return ["N","NE","E","SE","S","SW","W","NW"][Math.round(normalize(degrees) / 45) % 8];
}

function requestLocation() {
    if (!navigator.geolocation) { $("locationTitle").textContent = "Location unavailable"; $("locationDetails").textContent = "This device does not provide location services."; return; }
    $("locationTitle").textContent = "Finding your location…";
    $("locationDetails").textContent = "Requesting high-accuracy GPS position";
    navigator.geolocation.getCurrentPosition(updateLocation, locationError, { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
}

function locationError(error) {
    const message = error.code === 1 ? "Location permission was denied." : error.code === 3 ? "Location request timed out. Try again outdoors." : "Could not determine your location.";
    $("locationTitle").textContent = "Location required"; $("locationDetails").textContent = message;
    setStatus("warning", "Location unavailable", "Allow location access to calculate your local Qibla bearing.");
}

function startLocationWatch() {
    if (!navigator.geolocation) return;
    if (locationWatchId !== null) navigator.geolocation.clearWatch(locationWatchId);
    locationWatchId = navigator.geolocation.watchPosition(updateLocation, locationError, { enableHighAccuracy: true, timeout: 25000, maximumAge: 4000 });
}

async function startCompass() {
    if (compassStarted || compassStarting) return;
    compassStarting = true;
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
        try {
            if (latitude === null) {
                compassStarting = false;
                setStatus("warning", "Location needed", "Allow location access first. The Android compass will start as soon as coordinates are available.");
                return;
            }
            const plugin = window.IqrCompassNative || (window.Capacitor.Plugins && window.Capacitor.Plugins.IqrCompass);
            if (plugin) {
                await plugin.addListener("heading", onNativeHeading);
                const modelDeclination = window.IqrWmm2025?.declination(latitude, longitude, altitude);
                if (!Number.isFinite(modelDeclination)) throw new Error("WMM2025 declination is unavailable.");
                await plugin.start({ latitude, longitude, altitude, declination: modelDeclination });
                nativeCompass = true; compassStarted = true; compassStarting = false;
                $("enableCompass").hidden = true;
                $("sensorSource").textContent = "Android sensor fusion";
                setStatus("warning", "Compass starting", "Waiting for the Android rotation-vector sensor.");
                return;
            }
        } catch (error) { console.warn("Native compass unavailable; trying browser sensor.", error); }
    }
    if (typeof DeviceOrientationEvent === "undefined") {
        compassStarting = false;
        setStatus("warning", "Compass unavailable", "This device or browser does not expose a compass sensor. The numeric Qibla bearing is still available.");
        $("sensorAccuracy").textContent = "Unavailable"; $("sensorSource").textContent = "No orientation sensor";
        return;
    }
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
        try {
            const permission = await DeviceOrientationEvent.requestPermission();
            if (permission !== "granted") throw new Error("Motion permission was not granted.");
        } catch (error) {
            setStatus("warning", "Compass permission needed", "Allow motion and orientation access, then try again.");
            $("enableCompass").hidden = false; compassStarting = false; return;
        }
    }
    window.addEventListener("deviceorientationabsolute", onAbsoluteOrientation, true);
    window.addEventListener("deviceorientation", onFallbackOrientation, true);
    compassStarted = true; compassStarting = false; $("enableCompass").hidden = true;
    $("sensorSource").textContent = "Browser orientation sensor";
    setStatus("warning", "Compass starting", "Waiting for a reliable absolute heading.");
    setTimeout(() => {
        if (!orientationSeen) setStatus("warning", "Compass heading unavailable", "This browser did not provide a verified absolute heading. Use the numeric bearing with a trusted compass.");
    }, 4000);
}

function startNativeCompassIfAvailable() {
    if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && !compassStarted) startCompass();
}

function onNativeHeading(data) {
    if (!data || !Number.isFinite(Number(data.headingTrue))) return;
    headingMagnetic = normalize(Number(data.headingMagnetic));
    headingTrue = circularSmooth(normalize(Number(data.headingTrue)));
    playCompassRotationSound(headingTrue);
    headingReferenceKnown = true;
    sensorReliable = Number(data.accuracy) >= 2;
    declination = Number(data.declination);
    orientationSeen = true;
    $("northReference").textContent = "True";
    $("headingValue").textContent = headingTrue.toFixed(1) + "°";
    $("declinationValue").textContent = (declination >= 0 ? "+" : "") + declination.toFixed(1) + "°";
    $("sensorAccuracy").textContent = accuracyLabel(data.accuracy);
    $("sensorSource").textContent = data.sensor || "Android rotation vector";
    $("accuracyText").textContent = "Android sensor status: " + accuracyLabel(data.accuracy) + ". Declination correction is applied using the device's geomagnetic model.";
    renderCompass();
}

function accuracyLabel(value) {
    return value === 3 ? "High" : value === 2 ? "Medium" : value === 1 ? "Low" : value === 0 ? "Unreliable" : "Unknown";
}

function onAbsoluteOrientation(event) {
    if (typeof event.alpha !== "number" || event.absolute !== true) return;
    orientationSeen = true;
    const raw = normalize(360 - event.alpha + (screen.orientation?.angle || 0));
    // Browser absolute events are not consistently tagged as magnetic or true north.
    // Do not silently apply declination a second time; show the source limitation.
    headingTrue = circularSmooth(raw);
    playCompassRotationSound(headingTrue);
    headingReferenceKnown = false;
    sensorReliable = false;
    $("sensorAccuracy").textContent = "Unrated";
    $("sensorSource").textContent = "Absolute browser orientation";
    $("accuracyText").textContent = "Browser reports an absolute orientation, but does not expose a dependable sensor accuracy or declination reference here. Treat the live arrow as indicative.";
    $("northReference").textContent = "Unknown";
    renderCompass();
}

function onFallbackOrientation(event) {
    if (orientationSeen) return;
    // Safari exposes a dedicated compass heading on supported iPhones/iPads.
    if (typeof event.webkitCompassHeading === "number" && Number.isFinite(event.webkitCompassHeading) && event.webkitCompassHeading >= 0) {
        orientationSeen = true;
        headingMagnetic = normalize(event.webkitCompassHeading);
        const modelDeclination = window.IqrWmm2025?.declination(latitude, longitude, altitude);
        const reportedAccuracy = Number(event.webkitCompassAccuracy);
        sensorReliable = Number.isFinite(reportedAccuracy) && reportedAccuracy >= 0 && reportedAccuracy <= 15;
        if (Number.isFinite(modelDeclination)) {
            declination = modelDeclination;
            headingTrue = circularSmooth(normalize(headingMagnetic + declination));
            playCompassRotationSound(headingTrue);
            headingReferenceKnown = true;
            $("northReference").textContent = "True";
            $("declinationValue").textContent = (declination >= 0 ? "+" : "") + declination.toFixed(1) + "°";
        } else {
            headingTrue = circularSmooth(headingMagnetic);
            playCompassRotationSound(headingTrue);
            headingReferenceKnown = false;
            $("northReference").textContent = "Magnetic";
        }
        $("sensorAccuracy").textContent = Number.isFinite(reportedAccuracy) && reportedAccuracy >= 0 ? "±" + reportedAccuracy.toFixed(0) + "°" : "Unrated";
        $("sensorSource").textContent = "iOS magnetic compass";
        $("accuracyText").textContent = Number.isFinite(modelDeclination)
            ? "iOS magnetic heading corrected with WMM2025. Reported compass accuracy: " + (Number.isFinite(reportedAccuracy) ? "±" + reportedAccuracy.toFixed(0) + "°." : "not supplied.")
            : "iOS supplies a magnetic heading, but a local magnetic-declination model is unavailable in this browser. The live alignment is therefore not verified.";
        renderCompass();
        return;
    }
    if (event.absolute !== true) return;
    onAbsoluteOrientation(event);
}

function renderCompass() {
    if (headingTrue === null) return;
    $("compassRing").style.transform = "rotate(" + (-headingTrue) + "deg)";
    if (qiblaBearing === null) return;
    const delta = angleDiff(qiblaBearing, headingTrue);
    // The Qibla pointer lives inside the compass dial. Its bearing is fixed
    // relative to north; the entire dial and pointer rotate together with the phone.
    $("qiblaPointer").style.transform = "rotate(" + qiblaBearing + "deg)";
    if (!headingReferenceKnown) {
        $("turnValue").textContent = "Verify";
        setStatus("warning", "North reference uncertain", "Your browser does not identify whether this heading is true or magnetic north. Do not rely on the live alignment alone.");
        return;
    }
    if (!sensorReliable) {
        $("turnValue").textContent = "Check";
        setStatus("warning", "Compass accuracy is low", "Android reports an unreliable or low-confidence sensor reading. Move away from magnetic interference and follow the device calibration guidance.");
        return;
    }
    $("turnValue").textContent = Math.abs(delta) < 1 ? "Aligned" : (delta > 0 ? "Right " : "Left ") + Math.round(Math.abs(delta)) + "°";
    if (Math.abs(delta) <= 3) setStatus("good", "Qibla aligned", "Your phone is pointing toward the calculated Qibla direction.");
    else if (Math.abs(delta) <= 8) setStatus("good", "Almost aligned", "Make a small adjustment to face the Qibla.");
    else setStatus("warning", "Turn toward the Qibla", "Turn " + (delta > 0 ? "right " : "left ") + Math.round(Math.abs(delta)) + "°.");
}

function setupCompassSound() {
    const button = $("compassSoundToggle");
    if (!button) return;
    button.addEventListener("click", async () => {
        compassSoundEnabled = !compassSoundEnabled;
        if (compassSoundEnabled) {
            try {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                if (!AudioContextClass) throw new Error("Web Audio is unavailable.");
                if (!compassAudioContext) compassAudioContext = new AudioContextClass();
                if (compassAudioContext.state === "suspended") await compassAudioContext.resume();
                button.setAttribute("aria-pressed", "true");
                button.innerHTML = '<i class="fa-solid fa-volume-high" aria-hidden="true"></i><span>Compass rotation sound: On</span>';
                if (headingTrue !== null) playCompassRatchet();
            } catch (error) {
                compassSoundEnabled = false;
                button.setAttribute("aria-pressed", "false");
                button.innerHTML = '<i class="fa-solid fa-volume-xmark" aria-hidden="true"></i><span>Sound unavailable on this browser</span>';
                console.warn("IQRANIX compass sound unavailable:", error);
            }
        } else {
            button.setAttribute("aria-pressed", "false");
            button.innerHTML = '<i class="fa-solid fa-volume-high" aria-hidden="true"></i><span>Compass rotation sound: Off</span>';
        }
    });
}

function playCompassRotationSound(heading) {
    if (!compassSoundEnabled || heading === null || !Number.isFinite(heading)) return;
    if (lastSoundHeading === null) {
        lastSoundHeading = heading;
        return;
    }
    const change = angleDiff(heading, lastSoundHeading);
    if (Math.abs(change) < 4) return;
    const now = performance.now();
    if (now - lastSoundAt < 65) return;
    lastSoundHeading = heading;
    lastSoundAt = now;
    playCompassRatchet();
}

function playCompassRatchet() {
    if (!compassSoundEnabled || !compassAudioContext || compassAudioContext.state !== "running") return;
    const ctx = compassAudioContext;
    const now = ctx.currentTime;
    // A soft, short filtered-noise scrape with a descending resonant click,
    // evoking a traditional compass's fine mechanical ratchet without being loud.
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.045));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) channel[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1650, now);
    filter.Q.setValueAtTime(1.15, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.045, now + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    noise.connect(filter).connect(noiseGain).connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.05);

    const tone = ctx.createOscillator();
    const toneGain = ctx.createGain();
    tone.type = "triangle";
    tone.frequency.setValueAtTime(620, now);
    tone.frequency.exponentialRampToValueAtTime(310, now + 0.035);
    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.exponentialRampToValueAtTime(0.018, now + 0.003);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    tone.connect(toneGain).connect(ctx.destination);
    tone.start(now);
    tone.stop(now + 0.045);
}

function calibrateCompass() {
    lastHeading = null; smoothHeading = null;
    $("accuracyText").textContent = "Move away from magnets and metal, then follow your phone manufacturer's figure-eight calibration guidance. IQRANIX cannot directly recalibrate the hardware sensor.";
    setStatus("warning", "Calibration guidance", "Move away from magnetic interference and follow the device's compass calibration prompt if shown.");
}

function closeInfo() { $("infoModal").hidden = true; }

function setup() {
    $("backButton").addEventListener("click", () => history.length > 1 ? history.back() : location.assign("index.html"));
    $("infoButton").addEventListener("click", () => $("infoModal").hidden = false);
    $("closeInfo").addEventListener("click", closeInfo);
    $("closeInfoButton").addEventListener("click", closeInfo);
    $("understandButton").addEventListener("click", closeInfo);
    $("refreshLocation").addEventListener("click", () => { requestLocation(); startLocationWatch(); });
    $("enableLocation").addEventListener("click", () => { requestLocation(); startLocationWatch(); });
    $("enableCompass").addEventListener("click", startCompass);
    setupCompassSound();
    $("calibrateButton").addEventListener("click", () => location.assign("qibla-calibration.html"));
    requestLocation(); startLocationWatch();
    if (window.Capacitor?.isNativePlatform?.()) {
        setStatus("warning", "Finding location for compass", "Android sensor fusion will start after your coordinates are available.");
    } else if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
        $("enableCompass").hidden = false;
        setStatus("warning", "Compass permission needed", "Tap Enable compass to grant motion access.");
    } else {
        startCompass();
    }
}

document.addEventListener("DOMContentLoaded", setup);
window.IqranixQibla = { requestLocation, startCompass, calculateQiblaBearing, calculateDistance, calibrateCompass };