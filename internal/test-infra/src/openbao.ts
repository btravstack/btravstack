import type {} from "vitest";
import type { TestProject } from "vitest/node";

import { OPENBAO_ROOT_TOKEN, sharedOpenBao } from "./containers.js";

declare module "vitest" {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- a module augmentation must be an interface; a type alias cannot merge
  interface ProvidedContext {
    __TESTCONTAINERS_OPENBAO_ADDRESS__: string;
    __TESTCONTAINERS_OPENBAO_ROOT_TOKEN__: string;
  }
}

/**
 * The address `transitKeys()` is pointed at through `KEYS_TRANSIT_ADDRESS`,
 * and the root token a fixture provisions its keys, policies and auth mounts
 * with — never the token the adapter under test is handed.
 */
export default async ({ provide }: TestProject): Promise<void> => {
  const openbao = await sharedOpenBao();

  provide(
    "__TESTCONTAINERS_OPENBAO_ADDRESS__",
    `http://${openbao.getHost()}:${openbao.getMappedPort(8200)}`,
  );
  provide("__TESTCONTAINERS_OPENBAO_ROOT_TOKEN__", OPENBAO_ROOT_TOKEN);
};
