import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "nopaiseh",
    short_name: "nopaiseh",
    display: "standalone",
    start_url: "/",
    background_color: "#f3f5f3",
    theme_color: "#1b4332",
    icons: [
      {
        src: "/brand/icon-32.png",
        sizes: "32x32",
        type: "image/png",
      },
      {
        src: "/brand/icon-180.png",
        sizes: "180x180",
        type: "image/png",
      },
      {
        src: "/brand/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/brand/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
