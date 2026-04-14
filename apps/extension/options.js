const form = document.getElementById("settings-form");
const apiBaseUrlInput = document.getElementById("apiBaseUrl");
const authTokenInput = document.getElementById("authToken");
const statusLabel = document.getElementById("status");

const showStatus = (message, tone = "ok") => {
  statusLabel.textContent = message;
  statusLabel.style.color = tone === "ok" ? "#6ee7b7" : "#fda4af";
};

const loadSettings = async () => {
  const { apiBaseUrl = "http://localhost:4000/api", authToken = "" } =
    await chrome.storage.sync.get(["apiBaseUrl", "authToken"]);

  apiBaseUrlInput.value = apiBaseUrl;
  authTokenInput.value = authToken;
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    await chrome.storage.sync.set({
      apiBaseUrl: apiBaseUrlInput.value.trim(),
      authToken: authTokenInput.value.trim()
    });

    showStatus("Settings saved.");
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "Failed to save settings.", "error");
  }
});

void loadSettings();

