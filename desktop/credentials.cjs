const { safeStorage, app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

function file() {
  return path.join(app.getPath("userData"), "gemini-key.enc");
}
function checkStorage() {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === "linux" &&
      safeStorage.getSelectedStorageBackend() === "basic_text")
  ) {
    throw Error(
      "Anahtar kasasına erişilemiyor. Sistem anahtarlığının kilidini açıp tekrar dene.",
    );
  }
}
function loadKey() {
  if (!fs.existsSync(file())) return "";
  checkStorage();
  return safeStorage.decryptString(fs.readFileSync(file()));
}
function saveKey(value) {
  checkStorage();
  const temporary = file() + ".tmp";
  fs.writeFileSync(temporary, safeStorage.encryptString(value), {
    mode: 0o600,
  });
  fs.renameSync(temporary, file());
}
function deleteKey() {
  fs.rmSync(file(), { force: true });
}
module.exports = { loadKey, saveKey, deleteKey };
