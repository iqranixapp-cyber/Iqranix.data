if (window.Capacitor?.isNativePlatform?.()) {
    try {
        const [{ registerPlugin }, { magvar }] = await Promise.all([
            import("@capacitor/core"),
            import("magvar")
        ]);
        window.IqrCompassNative = registerPlugin("IqrCompass");
        window.IqrWmm2025 = {
            declination(latitude, longitude, altitudeMeters = 0) {
                return magvar(latitude, longitude, altitudeMeters / 1000, new Date());
            }
        };
    } catch (error) {
        console.error("IQRANIX native compass or WMM2025 model could not initialize:", error);
    }
}