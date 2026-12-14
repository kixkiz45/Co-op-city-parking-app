import { bartowCamera } from "./server/bartowCamera";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

import { communityReadings } from "./server/community";
import { driverRooms } from "./server/driverRooms";

export default defineConfig({
  plugins: [react(), bartowCamera(), driverRooms(), communityReadings()],
  base: "./",
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  },
});
