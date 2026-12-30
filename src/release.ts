import { existsSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { join } from "node:path";
import { build, json, save, settings, type Build } from "./project.ts";
import { node, run } from "./runner.ts";
import { browserPort } from "./live.ts";

export const listing = (id: string) => {
  if (!/^[1-9]\d*$/.test(id))
    throw Error("Expected a numeric Greasy Fork script ID.");
  return "https://greasyfork.org/en/scripts/" + id;
};

export function assetURL(repo: string, slug: string) {
  if (!/^[\w][\w-]*\/[\w][\w.-]*$/.test(repo))
    throw Error("Specify a GitHub owner/repository.");
  return `https://github.com/${repo}/releases/latest/download/${slug}.user.js`;
}

const record = ".kw/publication.json";
export async function verifyVersion(id: string, version: string, get = fetch) {
  const url = listing(id);
  const response = await get(
    "https://api.greasyfork.org/en/scripts/" + id + ".json",
  );
  if (!response.ok)
    throw Error(
      "Cannot confirm listing: HTTP " + response.status + ". Check " + url,
    );
  const script = (await response.json()) as { id: number; version: string };
  if (String(script.id) !== id || script.version !== version)
    throw Error(
      `Expected ${version}, observed ${script.version} at ${url}. Sync may still be pending. Retry verify, not submission.`,
    );
  return { id, version, url };
}

async function confirm(id: string, version: string) {
  const result = await verifyVersion(id, version);
  mkdirSync(".kw", { recursive: true });
  save(record, result);
  console.log("Verified " + result.url + " v" + version);
}

// Pass the webhook secret only via stdin. Avoid copying it into the generated project.
async function webhook(repo: string) {
  const url = process.env.KW_GF_WEBHOOK_URL ?? "";
  const secret = process.env.KW_GF_WEBHOOK_SECRET;
  if (
    !/^https:\/\/api\.greasyfork\.org\/(?:[\w-]+\/)?users\/\d+[^/?#]*\/webhook$/.test(
      url,
    ) ||
    !secret
  )
    throw Error(
      "Set KW_GF_WEBHOOK_URL and KW_GF_WEBHOOK_SECRET from https://greasyfork.org/en/users/webhook-info in your terminal.",
    );
  const endpoint = "repos/" + repo + "/hooks";
  const urls = await run(
    ["gh", "api", endpoint, "--paginate", "--jq", ".[].config.url"],
    true,
  );
  if (urls.split(/\r?\n/).includes(url))
    throw Error(
      "Hook already exists. Check release events in GitHub settings.",
    );
  const proc = Bun.spawn(
    ["gh", "api", endpoint, "--method", "POST", "--input", "-", "--silent"],
    {
      stdin: new Blob([
        JSON.stringify({
          name: "web",
          active: true,
          events: ["release"],
          config: { url, secret, content_type: "json" },
        }),
      ]),
      stdout: "ignore",
      stderr: "ignore",
      windowsHide: true,
    },
  );
  if (await proc.exited)
    throw Error(
      "Webhook creation unconfirmed. Check repository settings and admin rights.",
    );
  console.log("Created GitHub release webhook.");
}

async function upload(repo: string, artifact: Build) {
  const visibility = await run(
    ["gh", "repo", "view", repo, "--json", "visibility", "--jq", ".visibility"],
    true,
  );
  if (visibility !== "PUBLIC")
    throw Error("GitHub sync needs a public repository.");
  await run([
    "gh",
    "release",
    "create",
    "v" + artifact.version,
    artifact.file,
    "--repo",
    repo,
    "--title",
    artifact.slug + " " + artifact.version,
    "--notes",
    "Userscript release " + artifact.version,
    "--latest",
  ]);
}

export async function release(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      id: { type: "string" },
      submit: { type: "boolean" },
      "import-only": { type: "boolean" },
    },
  });
  const [action, repo = ""] = positionals;
  if (
    !["direct", "github", "webhook", "verify"].includes(action) ||
    positionals.length !== (["github", "webhook"].includes(action) ? 2 : 1)
  )
    throw Error(
      "release direct [--id N] | github owner/repo [--id N] [--import-only] | webhook owner/repo | verify [--id N]. Use --submit to publish.",
    );
  const { slug, version } = settings();
  const id: string | undefined =
    values.id ?? (existsSync(record) ? json(record).id : undefined);
  if (id !== undefined) listing(id);
  if (action === "verify") {
    if (!id) throw Error("Specify --id N for the Greasy Fork listing.");
    return confirm(id, version);
  }
  const asset = repo ? assetURL(repo, slug) : "";
  if (action === "webhook") {
    if (!values.submit) {
      console.log("Would configure a release webhook on " + repo);
      return;
    }
    return webhook(repo);
  }
  const artifact = await build("release");
  console.log(
    "Checked " +
      artifact.file +
      " v" +
      version +
      (id ? " for " + listing(id) : ""),
  );
  if (asset) console.log("GitHub sync source: " + asset);
  if (!values.submit) {
    console.log(
      "Dry run. Review the artifact, metadata and destination before adding --submit.",
    );
    return;
  }
  if (asset) {
    if (!values["import-only"]) await upload(repo, artifact);
    if (id) return confirm(id, version);
    const response = await fetch(asset);
    if (!response.ok || (await response.text()) !== artifact.code)
      throw Error(
        "Release asset unavailable or different. Check GitHub and retry with --import-only.",
      );
  }

  const port = await browserPort(true);
  const result = await run(
    [
      node,
      join(import.meta.dir, "post.mjs"),
      String(port),
      artifact.file,
      id ?? "",
      asset,
    ],
    true,
  );
  const published = result.match(/^([1-9]\d*)$/)?.[1];
  if (!published)
    throw Error("Submission unconfirmed. Check the browser before retrying.");
  console.log("Found " + listing(published));
  await confirm(published, version);
}
