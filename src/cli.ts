#!/usr/bin/env bun
import { build, create } from "./project.ts";
import { dev, resume, review, status, stop } from "./live.ts";
import { testProject } from "./fixtures.ts";

const [action, ...args] = Bun.argv.slice(2);
try {
  switch (action) {
    case "create":
      create(args[0] ?? "");
      break;
    case "dev":
      await dev(
        args.find((a) => a !== "--once"),
        args.includes("--once"),
      );
      break;
    case "review":
      await review();
      break;
    case "resume":
      await resume();
      break;
    case "status":
      await status();
      break;
    case "stop":
      await stop();
      break;
    case "test":
      await testProject();
      break;
    case "build":
      console.log((await build("release")).file);
      break;
    case "release":
      await (await import("./release.ts")).release(args);
      break;
    default:
      console.log(
        "kw-userscript-harness create <name> | dev [URL] [--once] | status | review | resume | stop | test | build | release <direct|github|verify>",
      );
      if (action && !["--help", "-h"].includes(action)) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
