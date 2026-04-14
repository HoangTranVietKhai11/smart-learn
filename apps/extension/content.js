const BUTTON_ID = "smartlearn-save-button";
const TOAST_ID = "smartlearn-save-toast";

const createToast = (message, variant = "success") => {
  let toast = document.getElementById(TOAST_ID);

  if (!toast) {
    toast = document.createElement("div");
    toast.id = TOAST_ID;
    toast.style.position = "fixed";
    toast.style.right = "24px";
    toast.style.bottom = "24px";
    toast.style.zIndex = "999999";
    toast.style.padding = "14px 18px";
    toast.style.borderRadius = "16px";
    toast.style.fontSize = "14px";
    toast.style.fontWeight = "600";
    toast.style.boxShadow = "0 16px 48px rgba(0,0,0,0.28)";
    toast.style.transition = "opacity 180ms ease, transform 180ms ease";
    document.body.appendChild(toast);
  }

  toast.textContent = message;
  toast.style.background = variant === "success" ? "#10b981" : "#f43f5e";
  toast.style.color = "#020617";
  toast.style.opacity = "1";
  toast.style.transform = "translateY(0)";

  window.clearTimeout(toast.__hideTimer);
  toast.__hideTimer = window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(8px)";
  }, 2600);
};

const createButton = () => {
  const button = document.createElement("button");
  button.id = BUTTON_ID;
  button.type = "button";
  button.textContent = "Save to App";
  button.style.display = "inline-flex";
  button.style.alignItems = "center";
  button.style.justifyContent = "center";
  button.style.height = "40px";
  button.style.padding = "0 16px";
  button.style.borderRadius = "999px";
  button.style.border = "1px solid rgba(16,185,129,0.32)";
  button.style.background = "linear-gradient(135deg, rgba(16,185,129,0.18), rgba(56,189,248,0.14))";
  button.style.color = "#e2e8f0";
  button.style.fontSize = "14px";
  button.style.fontWeight = "700";
  button.style.cursor = "pointer";
  button.style.marginLeft = "12px";

  button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Saving...";

    chrome.runtime.sendMessage(
      {
        type: "SAVE_VIDEO",
        url: window.location.href
      },
      (response) => {
        if (chrome.runtime.lastError) {
          createToast(chrome.runtime.lastError.message, "error");
        } else if (!response?.ok) {
          createToast(response?.error ?? "Could not save this video.", "error");
        } else {
          createToast("Saved to SmartLearn");
        }

        button.disabled = false;
        button.textContent = "Save to App";
      }
    );
  });

  return button;
};

const mountButton = () => {
  if (!window.location.pathname.startsWith("/watch")) {
    return;
  }

  const target =
    document.querySelector("ytd-watch-metadata #top-level-buttons-computed") ||
    document.querySelector("ytd-watch-metadata #owner");

  if (!target || document.getElementById(BUTTON_ID)) {
    return;
  }

  target.appendChild(createButton());
};

const observer = new MutationObserver(() => {
  mountButton();
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true
});

let lastUrl = window.location.href;
window.setInterval(() => {
  if (window.location.href !== lastUrl) {
    lastUrl = window.location.href;
    document.getElementById(BUTTON_ID)?.remove();
    mountButton();
  }
}, 800);

mountButton();

