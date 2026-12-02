const { test } = require("node:test");
const assert = require("node:assert/strict");
const { missingDependencies } = require("../scripts/check-dependencies.cjs");

test("reports missing QR dependency after a pull", () => {
  const resolve = (name) => {
    if (name === "qrcode.react") {
      const error = new Error("not installed");
      error.code = "MODULE_NOT_FOUND";
      throw error;
    }
    return "/installed";
  };
  assert.deepEqual(missingDependencies(resolve), ["qrcode.react"]);
});

test("accepts installed dependencies and does not hide unrelated errors", () => {
  assert.deepEqual(missingDependencies(() => "/installed"), []);
  assert.throws(() => missingDependencies(() => { throw new Error("unexpected"); }), /unexpected/);
});
