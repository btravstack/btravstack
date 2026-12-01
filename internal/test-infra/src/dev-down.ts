import { getContainerRuntimeClient } from "testcontainers";

import { TEST_INFRA_LABEL } from "./containers.js";

// Reused containers and the fixed-name networks are never registered with Ryuk,
// so this is the only thing that removes them; the next run starts them again.
const docker = (await getContainerRuntimeClient()).container.dockerode;
const filters = { label: [TEST_INFRA_LABEL] };

const containers = await docker.listContainers({ all: true, filters });
await Promise.all(containers.map(({ Id }) => docker.getContainer(Id).remove({ force: true })));
// After the containers, and settled rather than all-or-nothing: Docker refuses to
// remove a network an unlabelled container is still attached to, which is left as is.
const networks = await docker.listNetworks({ filters });
const removals = await Promise.allSettled(networks.map(({ Id }) => docker.getNetwork(Id).remove()));
const kept = networks.filter((_, index) => removals[index]?.status === "rejected");

process.stdout.write(
  `Removed ${containers.length} containers and ${networks.length - kept.length} networks labelled ${TEST_INFRA_LABEL}.\n`,
);
if (kept.length > 0) {
  process.stdout.write(
    `Kept ${kept.map(({ Name }) => Name).join(", ")}: still used by other containers.\n`,
  );
}
