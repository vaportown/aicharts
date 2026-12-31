// Verify or copy the reviewed files from local Git objects, never a moving branch or a working tree.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const ui = "53894243c88c8675a98d5392b026438f992850e7"; // Vapor UI v0.1.15
const catalog = "24bab368db8d0f8b332123eb38e0845449a47aa4"; // Git blob for Vapor's fixtures/opencode-models.json
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const cssDigest = "cd1135c576b6931ae54378320406831197a32782d93ab259ea84de0340e5ddbc";

export const files = {
  "app/(catalog)/vapor-tokens.css": "6691e422f31efb109e4d874c52b2b5d50ac3cc4492ad9728a275974d92858e90",
  "public/model-marks/opencode.svg": "7cfa6e9d6726f7c9fa26c7d9aef0dfec52d20a137380454340f30f12ccbfd302",
  "public/model-marks/VAPOR-UI-LICENSE.txt": "14f70018a09c2c389ba6a18986d834cd3e93c06684b321c72fae055e956607b4",
  "data/opencode-models.json": "46a18ebc655ac4e2beb383373cbd99261f3006ae02215e1a840fa460e4e23e97",
} as const;
type File = keyof typeof files;
const paths = Object.keys(files) as File[];
const target = (file: File) => new URL("../" + file, import.meta.url);

function colors(source: Buffer): Buffer {
  if (sha(source) !== cssDigest) throw new Error("Review the Vapor UI stylesheet before extracting colors");
  const css = source.toString("utf8");
  const selection = css.slice(0, css.indexOf("/* Font resources")).split("\n")
    .filter(line => !line.includes("--vapor-") || line.includes("--vapor-status-"))
    .join("\n").trimEnd().replaceAll("data-vapor-appearance", "data-theme");
  return Buffer.from(selection + "\n");
}

export function verify(read: (file: File) => Buffer = file => readFileSync(target(file))) {
  for (const file of paths) if (sha(read(file)) !== files[file]) throw new Error(`Review the source for ${file}`);
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    vapor: { type: "string", default: "../vapor" }, ui: { type: "string", default: "../vapor-ui" },
    write: { type: "boolean" },
  } });
  const blob = (repo: string, ref: string) => execFileSync("git", ["-C", repo, "cat-file", "blob", ref]);
  const fromUI = (path: string) => blob(values.ui, ui + ":" + path);
  const source: Record<File, Buffer> = {
    "app/(catalog)/vapor-tokens.css": colors(fromUI("web/vapor-tokens.css")),
    "public/model-marks/opencode.svg": fromUI("marks/files/opencode.svg"),
    "public/model-marks/VAPOR-UI-LICENSE.txt": fromUI("LICENSES/MIT.txt"),
    "data/opencode-models.json": blob(values.vapor, catalog),
  };
  verify(file => source[file]);
  if (values.write) for (const file of paths) writeFileSync(target(file), source[file]);
  verify();
  console.log("Vapor suggestions, status colors, OpenCode mark, and license match their reviewed Git objects.");
}
