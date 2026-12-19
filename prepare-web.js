
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const OUTPUT = path.join(ROOT, "www");

const EXCLUDED = new Set([
    ".git",
    ".github",
    "node_modules",
    "www",
    "android",
    "ios",
    ".idea",
    ".gradle"
]);

function copyWebsite(source, destination) {
    fs.mkdirSync(destination, { recursive: true });

    for (const item of fs.readdirSync(source, {
        withFileTypes: true
    })) {
        if (EXCLUDED.has(item.name)) continue;

        const sourcePath = path.join(source, item.name);
        const destinationPath = path.join(destination, item.name);

        if (item.isDirectory()) {
            copyWebsite(sourcePath, destinationPath);
        } else if (item.isFile()) {
            fs.copyFileSync(sourcePath, destinationPath);
        }
    }
}

try {
    if (!fs.existsSync(path.join(ROOT, "index.html"))) {
        throw new Error("index.html was not found in the repository root.");
    }

    fs.rmSync(OUTPUT, {
        recursive: true,
        force: true
    });

    copyWebsite(ROOT, OUTPUT);

    console.log("IQRANIX website successfully prepared.");
    console.log("Web assets location:", OUTPUT);
} catch (error) {
    console.error("IQRANIX preparation failed:", error.message);
    process.exit(1);
}
