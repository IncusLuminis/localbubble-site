/**
 * Existing Local Bubble consent banner. Consent V1 replaces the internal
 * decision/storage mechanism; this file keeps the same non-blocking panel,
 * equal Accept/Decline actions, and first-visit placement.
 */

export interface CookieConsentBannerOptions {
  onAccept: () => void;
  onDecline: () => void;
}

export function shouldShowConsentBanner(decision: "accepted" | "declined" | "undecided"): boolean {
  return decision === "undecided";
}

export function createCookieConsentBanner(options: CookieConsentBannerOptions): HTMLDivElement {
  const banner = document.createElement("div");
  banner.id = "cookie-consent-banner";
  banner.className = "panel cookie-consent-banner";
  banner.setAttribute("role", "region");
  banner.setAttribute("aria-label", "Cookie consent");

  const message = document.createElement("p");
  message.textContent =
    "This site can remember your Settings choices (star rendering style, radius, and the tuning sliders) in your browser's local storage so they're still set the next time you visit. Accept to enable that, or decline to keep using the defaults every visit.";
  banner.appendChild(message);

  const actions = document.createElement("div");
  actions.className = "cookie-consent-banner-actions";

  const declineButton = document.createElement("button");
  declineButton.type = "button";
  declineButton.textContent = "Decline";
  declineButton.addEventListener("click", () => {
    options.onDecline();
    banner.remove();
  });

  const acceptButton = document.createElement("button");
  acceptButton.type = "button";
  acceptButton.textContent = "Accept";
  acceptButton.addEventListener("click", () => {
    options.onAccept();
    banner.remove();
  });

  actions.append(declineButton, acceptButton);
  banner.appendChild(actions);

  return banner;
}
