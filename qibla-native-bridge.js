if (window.Capacitor?.isNativePlatform?.()) {
    try {
        const { registerPlugin } = await import("@capacitor/core");
        window.IqrCompassNative = registerPlugin("IqrCompass");
    } catch (error) {
        console.error("IQRANIX native compass bridge could not initialize:", error);
    }
}