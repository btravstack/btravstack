import { defineConfig, mergeConfig } from "vitest/config";

import shared, { covered } from "../../vitest.shared.js";

export default mergeConfig(
  shared,
  defineConfig({
    test: {
      // The one LocalStack and the one OpenBao the whole gate shares. Tests
      // separate by key, each under a UUID name, needing no cleanup.
      globalSetup: [
        "@btravstack/internal-test-infra/localstack",
        "@btravstack/internal-test-infra/openbao",
      ],
      // The AWS SDK's default credential chain, as a deployment's platform
      // would inject it; the emulator accepts any.
      env: { AWS_ACCESS_KEY_ID: "test", AWS_SECRET_ACCESS_KEY: "test" },
      // The image pulls dominate a cold run.
      hookTimeout: 120_000,
      coverage: covered(),
    },
  }),
);
