import type { MetadataRoute } from "next";

/** Lets students add TheQuestConnect to their phone's home screen with the TQC icon (FR-UI-3). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TheQuestConnect · The Quest Center",
    short_name: "TheQuestConnect",
    description: "Your journey with The Quest Center: plan, learn, practise and get placed.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#008594",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
