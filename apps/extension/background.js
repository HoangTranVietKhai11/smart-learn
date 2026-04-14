const DEFAULT_API_URL = "http://localhost:4000/api";

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(["apiBaseUrl", "authToken"]);

  if (!existing.apiBaseUrl) {
    await chrome.storage.sync.set({
      apiBaseUrl: DEFAULT_API_URL
    });
  }

  if (!existing.authToken) {
    await chrome.storage.sync.set({
      authToken: ""
    });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "SAVE_VIDEO") {
    return false;
  }

  (async () => {
    try {
      const { apiBaseUrl = DEFAULT_API_URL, authToken = "" } = await chrome.storage.sync.get([
        "apiBaseUrl",
        "authToken"
      ]);

      if (!authToken) {
        sendResponse({
          ok: false,
          error: "Set your SmartLearn JWT token in the extension options first."
        });
        return;
      }

      const baseUrl = apiBaseUrl.replace(/\/$/, "");
      const response = await fetch(`${baseUrl}/courses/import`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({
          url: message.url
        })
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        sendResponse({
          ok: false,
          error: payload?.error?.message ?? "Unable to save this video to SmartLearn."
        });
        return;
      }

      sendResponse({
        ok: true,
        course: payload?.data ?? null
      });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Unexpected extension error."
      });
    }
  })();

  return true;
});

