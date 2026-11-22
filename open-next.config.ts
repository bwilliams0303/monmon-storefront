// Read by OpenNext, which SST runs to package the site for Lambda (`npx @opennextjs/aws build`).
//
// OpenNext leaves sharp out of the server function on purpose, and SST's `server.install` does
// nothing for a function that arrives already bundled, so the deployed server had no sharp at all
// and every product photo upload failed with "Cannot find package 'sharp'" (2026-11-22). This is
// OpenNext's own switch for it: install sharp, built for Lambda's Linux, into the server function.
import pkg from "./package.json" with { type: "json" };

const config = {
  default: {
    install: {
      packages: [`sharp@${pkg.dependencies.sharp}`],
      // Must match the server function's architecture (SST's default, x86_64; infra/web.ts).
      arch: "x64" as const,
      // npm picks sharp's prebuilt binary by --cpu and --libc; OpenNext only passes --os and --arch,
      // which leaves the Linux binary out when the build runs on another kind of machine.
      additionalArgs: "--cpu=x64 --libc=glibc",
    },
  },
};

export default config;
