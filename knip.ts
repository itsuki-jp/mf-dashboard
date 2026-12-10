import type { KnipConfig } from "knip";

const config: KnipConfig = {
  ignoreBinaries: ["bws"],
  workspaces: {
    "apps/crawler": {
      ignore: ["src/hooks/helpers.ts"],
    },
    "packages/db": {
      entry: ["src/migrate.ts"],
    },
  },
};

export default config;
