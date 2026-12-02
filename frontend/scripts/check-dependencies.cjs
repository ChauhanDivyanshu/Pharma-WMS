// Fail early with a useful recovery step after pulling a changed package-lock.
const path = require("path");

function missingDependencies(resolve = require.resolve) {
  return ["next/package.json", "qrcode.react"].filter((name) => {
    try {
      resolve(name, { paths: [path.resolve(__dirname, "..")] });
      return false;
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
      return true;
    }
  });
}

if (require.main === module) {
  const missing = missingDependencies();
  if (missing.length) {
    console.error(`Missing frontend dependencies: ${missing.join(", ")}.`);
    console.error("Stop the dev server, open PowerShell in the frontend folder, run `npm ci`, then retry `npm run dev`.");
    process.exitCode = 1;
  }
}

module.exports = { missingDependencies };
