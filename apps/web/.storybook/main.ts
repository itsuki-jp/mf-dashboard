import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StorybookConfig } from "@storybook/nextjs-vite";

const __dirname = dirname(fileURLToPath(import.meta.url));

const config: StorybookConfig = {
  stories: ["../src/components/**/*.stories.@(ts|tsx)"],
  framework: "@storybook/nextjs-vite",
  addons: ["@storybook/addon-a11y", "@storybook/addon-vitest"],
  features: {
    experimentalRSC: true,
  },
  async viteFinal(config) {
    const existingAlias = config.resolve?.alias;
    const baseAlias = Array.isArray(existingAlias)
      ? existingAlias
      : Object.entries(existingAlias ?? {}).map(([find, replacement]) => ({ find, replacement }));

    return {
      ...config,
      resolve: {
        ...config.resolve,
        // Mock only the package root; subpath imports (e.g. profile-scope) resolve to real sources.
        alias: [
          ...baseAlias,
          {
            find: /^@mf-dashboard\/db$/,
            replacement: join(__dirname, "../__mocks__/@mf-dashboard/db.ts"),
          },
        ],
      },
    };
  },
};

export default config;
