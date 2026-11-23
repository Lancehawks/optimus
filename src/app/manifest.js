// Makes Optimus installable ("Add to Home Screen"). On iPhone, web push only
// works once the app is installed this way (iOS 16.4 and later).
export default function manifest() {
  return {
    id: "/",
    name: "Optimus",
    short_name: "Optimus",
    description: "The Lancehawks workspace: tasks, calendar, notes and projects.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f4f3f0",
    theme_color: "#f4f3f0",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
